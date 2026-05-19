import json
import re
import zipfile
from datetime import timedelta
from io import BytesIO

from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.paginator import EmptyPage, Paginator
from django.core.exceptions import ValidationError
from django.http import HttpResponse
from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.text import slugify
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.decorators import action
from rest_framework import viewsets, permissions

from .management.commands.seed_demo import seed_demo_data
from .models import (
    AuditLog,
    ApplicantType,
    Award,
    Bid,
    BidAIInsight,
    BidCriterionScore,
    BidEvaluation,
    BidStatus,
    CommitteeDecisionStatus,
    CommitteeMember,
    Complaint,
    ComplaintStatus,
    ComplaintResolutionLog,
    CommitteePermissionRole,
    EvaluationRecommendation,
    ContractStatus,
    Lot,
    LotStatus,
    NotificationChannel,
    NotificationEvent,
    OpeningPermissionStatus,
    Organization,
    Tender,
    TenderStatus,
    TenderScopeType,
    UserRole,
    Clarification,
)
from .notifications import (
    create_dashboard_notification,
    create_sms_placeholder,
    notify_award_result,
    notify_tender_republished,
    notify_tender_creator_action,
    schedule_contract_milestone_reminders,
    queue_tender_notification,
    schedule_evaluation_notifications,
    schedule_review_notifications,
    schedule_tender_deadline_notifications,
    send_notification_email,
)
from .serializers import (
    AuditLogSerializer,
    AwardSerializer,
    BidAIInsightSerializer,
    BidCriterionScoreSerializer,
    AuthUserSerializer,
    BidEvaluationSerializer,
    BidSerializer,
    ComplaintSerializer,
    ContractMilestoneSerializer,
    EvaluationCriteriaSerializer,
    LotSerializer,
    NotificationEventSerializer,
    OrganizationStaffSerializer,
    OrganizationSerializer,
    PublicTenderSerializer,
    SupplierBidSerializer,
    TenderOverviewSerializer,
    TenderSerializer,
    TenderStatisticsSerializer,
    TenderVersionSerializer,
    ClarificationSerializer,
)
from .services import award_contract_started, recalculate_award_contract_progress
from .services import (
    build_dashboard_overview,
    build_supplier_performance,
    create_tender_version,
    create_bid_documents,
    create_tender_documents,
    generate_tender_reference,
    generate_staff_credentials,
    get_user_country_scopes,
    get_user_city_scopes,
    get_user_organization,
    get_user_state_scopes,
    has_permission,
    ensure_profile,
    get_user_role,
    generate_ai_insights_for_tender,
    is_2fa_verified,
    log_audit,
    invite_staff_member,
    normalize_country_scopes,
    normalize_scope_levels,
    normalize_text_scope_values,
    parse_json_list,
    scope_tender_queryset,
    seed_default_criteria,
    create_2fa_challenge,
    sync_committee_members,
    sync_tender_document_requirements,
    sync_tender_lots,
    tender_user_can_answer_clarifications,
    tender_user_can_complete_review,
    tender_user_can_grant_opening_permission,
    tender_user_can_open_bids,
    tender_is_accessible_by_user,
    supplier_can_view_tender_workflow,
    all_committee_reviews_completed,
    all_open_permissions_granted,
    next_bid_for_evaluation,
    get_committee_member_for_user,
    get_role_permission_matrix,
    get_role_permission_catalog,
    supplier_can_apply_to_tender,
    upsert_evaluation_from_criteria,
    verify_2fa_challenge,
)


def unauthorized_response():
    return Response({'detail': 'Authentication required.'}, status=status.HTTP_401_UNAUTHORIZED)


def forbidden_response():
    return Response({'detail': 'You do not have permission for this action.'}, status=status.HTTP_403_FORBIDDEN)


def resolve_lot_enabled(tender):
    return bool(getattr(tender, 'lots_enabled', False))


def safe_archive_part(value, fallback):
    cleaned = re.sub(r'[\\/:*?"<>|]+', '-', str(value or '')).strip()
    return cleaned or fallback


def supplier_archive_name(bid):
    profile = getattr(bid.supplier, 'profile', None)
    supplier_kind = getattr(profile, 'supplier_kind', '')
    if supplier_kind == 'individual':
        return bid.supplier.get_full_name() or bid.company_name or bid.contact_email or 'Individual'
    return bid.company_name or getattr(profile, 'company_name', '') or 'Company'


def bid_archive_folder(bid):
    tender_folder = safe_archive_part(bid.tender.title, 'Tender')
    supplier_folder = safe_archive_part(supplier_archive_name(bid), 'Supplier')
    if bid.lot_id and getattr(bid, 'lot', None):
        lot_folder = safe_archive_part(bid.lot.lot_number, 'Lot')
        return f"{tender_folder}/{lot_folder}/{supplier_folder}"
    return f"{tender_folder}/{supplier_folder}"


def bid_archive_filename(bid, document, index):
    original_name = document.file.name.split('/')[-1]
    title_part = safe_archive_part(document.title, original_name.rsplit('.', 1)[0])
    reference_part = safe_archive_part(bid.bid_reference, 'Bid')
    lot_prefix = ''
    if bid.lot_id and getattr(bid, 'lot', None):
        lot_prefix = f"{safe_archive_part(bid.lot.lot_number, 'Lot')}_"
    extension = ''
    if '.' in original_name:
        extension = '.' + safe_archive_part(original_name.rsplit('.', 1)[1], '')
    return f"{lot_prefix}{reference_part}_{index:02d}_{title_part}{extension}"


def archive_download_denial(tender, bid=None, lot=None):
    if tender.submission_open:
        return Response(
            {'detail': 'Bid documents can be downloaded after the tender closes.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if timezone.now() < tender.opening_at:
        return Response(
            {'detail': 'Bid documents are sealed until the tender opening time.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not all_open_permissions_granted(tender):
        return Response(
            {'detail': 'Bid documents are locked until all required committee opening permissions are granted.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if bid is not None and not bid.is_open_for_evaluation and not BidEvaluation.objects.filter(bid=bid).exists():
        return Response(
            {'detail': 'This bid is locked until it is opened for evaluation.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if bid is None:
        locked_bids = tender.bids.filter(is_open_for_evaluation=False, evaluation__isnull=True)
        if lot is not None:
            locked_bids = locked_bids.filter(lot=lot)
        if locked_bids.exists():
            label = 'lot archive' if lot is not None else 'tender archive'
            return Response(
                {'detail': f'Some bid documents are still locked. Unlock the relevant lots or bids before downloading the {label}.'},
                status=status.HTTP_403_FORBIDDEN,
            )
    return None


def write_bid_documents_to_archive(archive, bid):
    for index, document in enumerate(bid.documents.all(), start=1):
        if not document.file:
            continue
        filename = bid_archive_filename(bid, document, index)
        archive_path = f"{bid_archive_folder(bid)}/{filename}"
        document.file.open('rb')
        try:
            archive.writestr(archive_path, document.file.read())
        finally:
            document.file.close()


def build_bid_documents_archive_response(bids, archive_name):
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for bid in bids:
            write_bid_documents_to_archive(archive, bid)

    response = HttpResponse(buffer.getvalue(), content_type='application/zip')
    response['Content-Disposition'] = f'attachment; filename="{archive_name}"'
    response['Content-Length'] = str(len(buffer.getvalue()))
    return response


def required_document_keys(tender):
    requirements = list(tender.document_requirements.all())
    if requirements:
        return {item.key for item in requirements if item.required}
    return {
        str(item.get('id') or item.get('key') or '').strip()
        for item in (tender.submission_requirements or [])
        if item.get('required')
    }


def validate_required_bid_documents(tender, document_meta):
    required_keys = required_document_keys(tender)
    if not required_keys:
        return None
    uploaded_keys = {
        str(item.get('document_type') or item.get('id') or '').strip()
        for item in (document_meta or [])
    }
    missing = sorted(required_keys - uploaded_keys)
    if missing:
        return Response(
            {'detail': f'Required documents are missing: {", ".join(missing)}.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return None


def resolve_award_for_tender(tender_id, lot_id=None):
    awards = Award.objects.filter(tender_id=tender_id).prefetch_related('milestones')
    if lot_id:
        return awards.filter(lot_id=lot_id).first()
    return awards.filter(lot__isnull=True).first() or awards.first()


def opening_actions_denial(tender, award_message='This tender cannot be awarded until the opening time is reached.'):
    if tender.submission_open:
        return Response(
            {'detail': 'Bids cannot be opened or evaluated until the tender closes.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if timezone.now() < tender.opening_at:
        return Response(
            {'detail': award_message},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return None


def awarded_tender_lock_denial(tender):
    if tender.status in {TenderStatus.AWARDED, TenderStatus.NO_AWARDED}:
        return Response(
            {'detail': 'This tender is locked and evaluation is locked.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not resolve_lot_enabled(tender) and tender.awards.exists():
        return Response(
            {'detail': 'This tender is locked and evaluation is locked.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return None


def awarded_lot_lock_denial(bid):
    lot = getattr(bid, 'lot', None)
    if lot and lot.status in {LotStatus.AWARDED, LotStatus.CLOSED, LotStatus.CANCELLED}:
        return Response(
            {'detail': f'Lot {lot.lot_number} is locked and cannot be changed.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return None


def maybe_finalize_tender_no_award(tender, actor=None):
    if tender.status in {TenderStatus.AWARDED, TenderStatus.NO_AWARDED}:
        return tender.status

    bids = tender.bids.all()
    if resolve_lot_enabled(tender):
        lots = list(tender.lots.all())
        if not lots:
            return tender.status

        for lot in lots:
            lot_bids = bids.filter(lot=lot)
            lot_bid_count = lot_bids.count()
            next_status = None
            if lot_bid_count == 0:
                next_status = LotStatus.CLOSED
            else:
                awarded_count = lot_bids.filter(status=BidStatus.AWARDED).count()
                rejected_count = lot_bids.filter(status=BidStatus.REJECTED).count()
                if awarded_count == 1 and awarded_count + rejected_count == lot_bid_count:
                    next_status = LotStatus.AWARDED
                elif rejected_count == lot_bid_count:
                    next_status = LotStatus.CLOSED

            if next_status and lot.status != next_status:
                lot.status = next_status
                lot.save(update_fields=['status'])

        locked_statuses = {LotStatus.AWARDED, LotStatus.CLOSED, LotStatus.CANCELLED}
        if not all(lot.status in locked_statuses for lot in tender.lots.all()):
            return tender.status

        if tender.lots.filter(status=LotStatus.AWARDED).exists() or tender.awards.exists():
            if tender.status != TenderStatus.AWARDED:
                tender.status = TenderStatus.AWARDED
                tender.save(update_fields=['status', 'updated_at'])
            return tender.status

    else:
        bid_count = bids.count()
        if not bid_count:
            return tender.status

        if bids.filter(status=BidStatus.AWARDED).exists() or tender.awards.exists():
            if tender.status != TenderStatus.AWARDED:
                tender.status = TenderStatus.AWARDED
                tender.save(update_fields=['status', 'updated_at'])
            return tender.status

        evaluated_count = bids.filter(evaluation__isnull=False).count()
        rejected_count = bids.filter(status=BidStatus.REJECTED).count()
        if not (evaluated_count and evaluated_count == bid_count and rejected_count == bid_count):
            return tender.status

    was_notified = bool(tender.no_award_notified_at)
    if not was_notified:
        tender.no_award_notified_at = timezone.now()
    tender.status = TenderStatus.NO_AWARDED
    tender.save(update_fields=['status', 'no_award_notified_at', 'updated_at'])
    recipient = getattr(getattr(tender, 'created_by', None), 'email', '') or getattr(getattr(tender, 'created_by', None), 'username', '')
    message = (
        f'All bids for tender {tender.reference_number} have been scored and rejected. '
        'The tender is locked. You can republish it with new closing/opening times and supplier scope.'
    )
    if recipient and not was_notified:
        create_dashboard_notification(
            recipient=recipient,
            event_type='tender_no_awarded',
            message=message,
            payload={
                'tender_id': tender.id,
                'reference_number': tender.reference_number,
                'organization_id': tender.organization_id,
                'republish_prompt': True,
            },
        )
        if getattr(tender.created_by, 'email', ''):
            send_notification_email(
                f'Tender No Awarded: {tender.reference_number}',
                message,
                [tender.created_by.email],
            )
    if actor:
        create_tender_version(tender, user=actor, change_summary='Tender locked with no award')
    return tender.status


def creator_only_admin_action_denial(request, tender):
    if get_user_role(request.user) == UserRole.ADMIN and tender.created_by_id != request.user.id:
        return Response(
            {'detail': 'Organization admins can only change tenders they created.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


def organization_serializer_data(organization, request):
    data = OrganizationSerializer(organization, context={'request': request}).data
    data['role_permissions'] = get_role_permission_matrix(organization)
    data['permission_catalog'] = get_role_permission_catalog()
    return data


def scope_public_tender_queryset_for_request(queryset, request):
    role = get_user_role(getattr(request, 'user', None))
    if role and role != UserRole.SUPPLIER:
        organization = get_user_organization(request.user, create_missing=False)
        if not organization:
            return queryset.none()
        return queryset.filter(organization=organization)
    return queryset


def scope_public_award_queryset_for_request(queryset, request):
    role = get_user_role(getattr(request, 'user', None))
    if role and role != UserRole.SUPPLIER:
        organization = get_user_organization(request.user, create_missing=False)
        if not organization:
            return queryset.none()
        return queryset.filter(tender__organization=organization)
    return queryset


def validate_roles(request, allowed_roles):
    if not request.user.is_authenticated:
        return unauthorized_response()
    user_role = get_user_role(request.user)
    if user_role not in set(allowed_roles):
        return forbidden_response()
    privileged = {UserRole.SUPER_ADMIN, UserRole.ADMIN,
                  UserRole.PROCUREMENT_OFFICER, UserRole.COMMITTEE_MEMBER}
    if user_role in privileged and not is_2fa_verified(request.user):
        return Response(
            {'detail': 'Two-factor verification required.', 'requires_2fa': True},
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


def validate_admin(request):
    return validate_roles(
        request,
        [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER],
    )


def validate_committee_or_admin(request):
    return validate_roles(
        request,
        [UserRole.SUPER_ADMIN, UserRole.ADMIN,
            UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER, UserRole.COMMITTEE_MEMBER],
    )


def validate_supplier(request):
    if not request.user.is_authenticated:
        return unauthorized_response()
    if get_user_role(request.user) != UserRole.SUPPLIER:
        return forbidden_response()
    return None


class AuthSessionAPIView(APIView):
    def get(self, request):
        if not request.user.is_authenticated:
            return Response({'authenticated': False, 'user': None})
        if get_user_role(request.user) != UserRole.SUPPLIER:
            get_user_organization(request.user, create_missing=True)
        return Response({'authenticated': True, 'user': AuthUserSerializer(request.user, context={'request': request}).data})


class LoginAPIView(APIView):
    def post(self, request):
        identifier = str(request.data.get(
            'identifier', request.data.get('email', ''))).strip()
        password = request.data.get('password', '')
        if not identifier or not password:
            return Response(
                {'detail': 'Email/username and password are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user_record = User.objects.filter(
            Q(username__iexact=identifier) | Q(email__iexact=identifier)
        ).first()
        user = authenticate(
            request, username=user_record.username if user_record else identifier, password=password)
        if not user:
            return Response(
                {'detail': 'Invalid email/username or password.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        ensure_profile(
            user, role=UserRole.ADMIN if user.is_staff else UserRole.SUPPLIER)
        profile = getattr(user, 'profile', None)
        if profile and profile.role != UserRole.SUPPLIER:
            get_user_organization(user, create_missing=True)
        token, _ = Token.objects.get_or_create(user=user)
        response = {
            'token': token.key,
            'user': AuthUserSerializer(user, context={'request': request}).data,
            'requires_2fa': bool(profile and profile.two_factor_enabled),
        }
        if profile and profile.two_factor_enabled:
            response['detail'] = '2FA is enabled for this account. Integrate OTP verification before privileged actions.'
        log_audit(request, 'logged_in', 'user', user.id)
        return Response(response)


class ForgotPasswordAPIView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        identifier = str(request.data.get('identifier', request.data.get('email', ''))).strip()
        if not identifier:
            return Response({'detail': 'Email or username is required.'}, status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.filter(
            Q(username__iexact=identifier) | Q(email__iexact=identifier)
        ).first()
        if not user or not user.email:
            return Response({'detail': 'If the account exists, a temporary password has been sent to the registered email.'})

        profile = ensure_profile(user, role=UserRole.ADMIN if user.is_staff else UserRole.SUPPLIER)
        _, temporary_password = generate_staff_credentials(user.email)
        user.set_password(temporary_password)
        user.save(update_fields=['password'])
        profile.must_change_password = True
        profile.save(update_fields=['must_change_password'])
        Token.objects.filter(user=user).delete()

        send_notification_email(
            'E-Tender Temporary Password',
            (
                f'Hello {user.get_full_name() or user.username},\n\n'
                'A temporary password was requested for your E-Tender account.\n'
                f'Username: {user.username}\n'
                f'Temporary password: {temporary_password}\n\n'
                'Please sign in and change this password immediately.'
            ),
            [user.email],
        )
        return Response({'detail': 'If the account exists, a temporary password has been sent to the registered email.'})


class TwoFactorRequestAPIView(APIView):
    def post(self, request):
        if not request.user.is_authenticated:
            return unauthorized_response()

        profile = getattr(request.user, 'profile', None)
        role = get_user_role(request.user)
        privileged = {UserRole.SUPER_ADMIN, UserRole.ADMIN,
                      UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER, UserRole.COMMITTEE_MEMBER}
        if role not in privileged:
            return Response({'detail': '2FA is only required for privileged roles.'}, status=status.HTTP_400_BAD_REQUEST)
        if not profile or not profile.two_factor_enabled:
            return Response({'detail': 'Enable 2FA on profile before requesting a code.'}, status=status.HTTP_400_BAD_REQUEST)

        channel = profile.two_factor_method or 'email'
        _, code = create_2fa_challenge(request.user, channel=channel)
        if channel == 'sms':
            create_sms_placeholder(
                recipient=profile.phone,
                event_type='two_factor_code',
                message=f'Your verification code is {code}',
                payload={'user_id': request.user.id},
            )
        else:
            send_notification_email(
                'E-Tender Verification Code',
                f'Your verification code is {code}. It expires in 10 minutes.',
                [request.user.email],
            )
        return Response({'detail': 'Verification code sent.', 'channel': channel})


class TwoFactorVerifyAPIView(APIView):
    def post(self, request):
        if not request.user.is_authenticated:
            return unauthorized_response()

        code = str(request.data.get('code', '')).strip()
        if not code:
            return Response({'detail': 'Code is required.'}, status=status.HTTP_400_BAD_REQUEST)

        if not verify_2fa_challenge(request.user, code):
            return Response({'detail': 'Invalid or expired code.'}, status=status.HTTP_400_BAD_REQUEST)

        log_audit(request, 'verified_two_factor', 'user', request.user.id)
        return Response({'detail': 'Two-factor verification successful.'})


class AccountProfileAPIView(APIView):
    def patch(self, request):
        if not request.user.is_authenticated:
            return unauthorized_response()

        user = request.user
        profile = ensure_profile(user, role=get_user_role(user))
        full_name = str(request.data.get('full_name', '')).strip()
        email = str(request.data.get('email', '')).strip().lower()
        raw_company_name = request.data.get('company_name', None)
        company_name = str(raw_company_name).strip() if raw_company_name is not None else None
        phone = str(request.data.get('phone', '')).strip()
        raw_country_scopes = request.data.get('country_scopes', None)
        raw_state_scopes = request.data.get('state_scopes', None)
        country_code = str(request.data.get('country_code', '')).strip().upper()
        company_logo = request.FILES.get('company_logo')

        if not full_name:
            return Response({'detail': 'Full name is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not email:
            return Response({'detail': 'Email is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(Q(username__iexact=email) | Q(email__iexact=email)).exclude(pk=user.pk).exists():
            return Response({'detail': 'A user with this email already exists.'}, status=status.HTTP_400_BAD_REQUEST)

        current_role = get_user_role(user)
        privileged_roles = {
            UserRole.SUPER_ADMIN,
            UserRole.ADMIN,
            UserRole.SOURCE_LEADER,
            UserRole.PROCUREMENT_OFFICER,
            UserRole.COMMITTEE_MEMBER,
        }
        if raw_country_scopes is not None and current_role not in privileged_roles:
            return Response({'detail': 'Country scopes can only be edited by staff users.'}, status=status.HTTP_403_FORBIDDEN)
        if raw_state_scopes is not None and current_role not in privileged_roles:
            return Response({'detail': 'State scopes can only be edited by staff users.'}, status=status.HTTP_403_FORBIDDEN)
        if country_code and current_role in privileged_roles and raw_country_scopes is not None:
            return Response({'detail': 'Use either country scopes or a single country code, not both.'}, status=status.HTTP_400_BAD_REQUEST)

        names = full_name.split(maxsplit=1)
        user.first_name = names[0]
        user.last_name = names[1] if len(names) > 1 else ''
        user.username = email
        user.email = email
        user.save(update_fields=['username', 'email',
                  'first_name', 'last_name'])

        profile.phone = phone
        update_fields = ['phone']
        if company_name is not None:
            profile.company_name = company_name
            update_fields.append('company_name')
        if company_logo:
            profile.company_logo = company_logo
            update_fields.append('company_logo')
        if raw_country_scopes is not None:
            profile.country_scopes = normalize_country_scopes(
                raw_country_scopes, fallback=None)
            update_fields.append('country_scopes')
        if raw_state_scopes is not None:
            profile.state_scopes = normalize_text_scope_values(raw_state_scopes)
            update_fields.append('state_scopes')
        elif country_code:
            profile.country_scopes = normalize_country_scopes(
                [country_code], fallback=None)
            update_fields.append('country_scopes')
        profile.save(update_fields=update_fields)

        log_audit(request, 'updated_profile', 'user', user.id, {
            'email': email,
            'role': current_role,
            'country_scopes': profile.country_scopes,
            'state_scopes': profile.state_scopes,
        })
        return Response({'user': AuthUserSerializer(user, context={'request': request}).data})


class AccountPasswordChangeAPIView(APIView):
    def post(self, request):
        if not request.user.is_authenticated:
            return unauthorized_response()

        profile = ensure_profile(
            request.user, role=get_user_role(request.user))
        old_password = str(request.data.get('old_password', ''))
        new_password = str(request.data.get('new_password', ''))
        confirm_password = str(request.data.get('confirm_password', ''))

        if not old_password or not new_password or not confirm_password:
            return Response({'detail': 'Current password, new password, and confirmation are required.'}, status=status.HTTP_400_BAD_REQUEST)
        if new_password != confirm_password:
            return Response({'detail': 'New password and confirmation do not match.'}, status=status.HTTP_400_BAD_REQUEST)
        if not request.user.check_password(old_password):
            return Response({'detail': 'Current password is incorrect.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            validate_password(new_password, user=request.user)
        except ValidationError as error:
            return Response({'detail': ' '.join(error.messages)}, status=status.HTTP_400_BAD_REQUEST)

        request.user.set_password(new_password)
        request.user.save(update_fields=['password'])
        if profile.must_change_password:
            profile.must_change_password = False
            profile.save(update_fields=['must_change_password'])
        Token.objects.filter(user=request.user).delete()
        token = Token.objects.create(user=request.user)

        log_audit(request, 'changed_password', 'user', request.user.id)
        return Response({
            'detail': 'Password updated successfully.',
            'token': token.key,
            'user': AuthUserSerializer(request.user, context={'request': request}).data,
        })


class OrganizationSettingsAPIView(APIView):
    def get(self, request):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        organization = get_user_organization(request.user, create_missing=True)
        return Response(organization_serializer_data(organization, request))

    def patch(self, request):
        denial = validate_roles(request, [UserRole.SUPER_ADMIN, UserRole.ADMIN])
        if denial:
            return denial

        organization = get_user_organization(request.user, create_missing=True)

        payload = {
            'name': request.data.get('name', organization.name),
            'registration_number': request.data.get('registration_number', organization.registration_number),
            'country_code': request.data.get('country_code', organization.country_code),
            'currency_code': request.data.get('currency_code', organization.currency_code),
            'timezone_name': request.data.get('timezone_name', organization.timezone_name),
            'timezone_offset': request.data.get('timezone_offset', organization.timezone_offset),
            'tagline': request.data.get('tagline', organization.tagline),
            'contact_email': request.data.get('contact_email', organization.contact_email),
            'contact_phone': request.data.get('contact_phone', organization.contact_phone),
            'website': request.data.get('website', organization.website),
            'address': request.data.get('address', organization.address),
            'departments': parse_json_list(request.data.get('departments', organization.departments)),
            'role_permissions': parse_json_list(request.data.get('role_permissions', organization.role_permissions)) if isinstance(request.data.get('role_permissions', organization.role_permissions), str) else request.data.get('role_permissions', organization.role_permissions),
            'is_active': str(request.data.get('is_active', organization.is_active)).lower() == 'true',
        }

        serializer = OrganizationSerializer(
            organization,
            data=payload,
            partial=True,
            context={'request': request},
        )
        serializer.is_valid(raise_exception=True)
        organization = serializer.save()

        logo = request.FILES.get('logo')
        if logo:
            organization.logo = logo
            organization.save(update_fields=['logo'])

        return Response(organization_serializer_data(organization, request))


class OrganizationStaffListAPIView(APIView):
    def get(self, request):
        denial = validate_roles(request, [UserRole.SUPER_ADMIN, UserRole.ADMIN])
        if denial:
            return denial

        organization = get_user_organization(request.user, create_missing=True)
        staff_users = User.objects.select_related('profile').filter(
            is_staff=True,
            profile__organization=organization,
        ).order_by('first_name', 'last_name', 'email', 'username')
        log_audit(request, 'listed_organization_staff', 'user', 'all', {
            'organization_id': organization.id,
        })
        return Response(OrganizationStaffSerializer(
            staff_users, many=True, context={'request': request}
        ).data)


class OrganizationStaffDetailAPIView(APIView):
    def patch(self, request, user_id):
        denial = validate_roles(request, [UserRole.SUPER_ADMIN, UserRole.ADMIN])
        if denial:
            return denial

        organization = get_user_organization(request.user, create_missing=True)
        staff_user = get_object_or_404(
            User.objects.select_related('profile').filter(
                is_staff=True,
                profile__organization=organization,
            ),
            pk=user_id,
        )
        staff_profile = ensure_profile(staff_user, role=get_user_role(staff_user))
        requester_role = get_user_role(request.user)
        current_role = get_user_role(staff_user)
        next_role = str(request.data.get('role', current_role)).strip()
        allowed_roles = {
            UserRole.SUPER_ADMIN,
            UserRole.ADMIN,
            UserRole.SOURCE_LEADER,
            UserRole.PROCUREMENT_OFFICER,
            UserRole.COMMITTEE_MEMBER,
        }
        if next_role not in allowed_roles:
            return Response({'detail': 'Invalid staff role.'}, status=status.HTTP_400_BAD_REQUEST)
        if requester_role != UserRole.SUPER_ADMIN and (
            current_role == UserRole.SUPER_ADMIN or next_role == UserRole.SUPER_ADMIN
        ):
            return Response(
                {'detail': 'Only super admins can manage super admin accounts.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        full_name = str(
            request.data.get('full_name', staff_user.get_full_name() or staff_user.username)
        ).strip()
        email = str(request.data.get('email', staff_user.email)).strip().lower()
        if not full_name:
            return Response({'detail': 'Full name is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not email:
            return Response({'detail': 'Email is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(
            Q(username__iexact=email) | Q(email__iexact=email)
        ).exclude(pk=staff_user.pk).exists():
            return Response({'detail': 'A user with this email already exists.'}, status=status.HTTP_400_BAD_REQUEST)

        raw_country_scopes = request.data.get('country_scopes', staff_profile.country_scopes)
        raw_state_scopes = request.data.get('state_scopes', staff_profile.state_scopes)
        raw_city_scopes = request.data.get('city_scopes', staff_profile.city_scopes)
        raw_permissions = request.data.get('user_permissions', staff_profile.user_permissions or {})
        if isinstance(raw_country_scopes, str):
            raw_country_scopes = parse_json_list(raw_country_scopes)
        if isinstance(raw_state_scopes, str):
            try:
                raw_state_scopes = parse_json_list(raw_state_scopes)
            except Exception:
                raw_state_scopes = [item.strip() for item in raw_state_scopes.split(',') if item.strip()]
        if isinstance(raw_city_scopes, str):
            try:
                raw_city_scopes = parse_json_list(raw_city_scopes)
            except Exception:
                raw_city_scopes = [item.strip() for item in raw_city_scopes.split(',') if item.strip()]
        if isinstance(raw_permissions, str):
            try:
                raw_permissions = json.loads(raw_permissions)
            except json.JSONDecodeError:
                raw_permissions = {}
        if not isinstance(raw_permissions, dict):
            raw_permissions = {}

        country_scopes = normalize_country_scopes(raw_country_scopes, fallback=None)
        state_scopes = normalize_text_scope_values(raw_state_scopes)
        city_scopes = normalize_text_scope_values(raw_city_scopes)
        creator_scopes = normalize_country_scopes(get_user_country_scopes(request.user), fallback=None)
        creator_state_scopes = normalize_text_scope_values(get_user_state_scopes(request.user))
        creator_city_scopes = normalize_text_scope_values(get_user_city_scopes(request.user))
        if requester_role != UserRole.SUPER_ADMIN:
            if country_scopes and not set(country_scopes).issubset(set(creator_scopes)):
                return Response({'detail': 'Country scopes must stay within your assigned countries.'}, status=status.HTTP_403_FORBIDDEN)
            if creator_state_scopes and state_scopes and not {
                item.lower() for item in state_scopes
            }.issubset({item.lower() for item in creator_state_scopes}):
                return Response({'detail': 'State scopes must stay within your assigned states.'}, status=status.HTTP_403_FORBIDDEN)
            if creator_city_scopes and city_scopes and not {
                item.lower() for item in city_scopes
            }.issubset({item.lower() for item in creator_city_scopes}):
                return Response({'detail': 'City scopes must stay within your assigned cities.'}, status=status.HTTP_403_FORBIDDEN)

        permission_catalog = get_role_permission_catalog()
        allowed_permission_keys = {
            permission['key']
            for permission in permission_catalog.get('staff_permissions', [])
        }
        role_defaults = get_role_permission_matrix(organization).get(next_role, {})
        user_permissions = {}
        for key, value in raw_permissions.items():
            if key in allowed_permission_keys and key in role_defaults:
                user_permissions[key] = bool(value)

        must_change_password = str(
            request.data.get('must_change_password', staff_profile.must_change_password)
        ).lower() == 'true'
        is_active = str(request.data.get('is_active', staff_user.is_active)).lower() == 'true'
        if staff_user.pk == request.user.pk and not is_active:
            return Response(
                {'detail': 'You cannot deactivate your own account.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        names = full_name.split(maxsplit=1)
        staff_user.first_name = names[0]
        staff_user.last_name = names[1] if len(names) > 1 else ''
        staff_user.username = email
        staff_user.email = email
        staff_user.is_staff = True
        staff_user.is_superuser = next_role == UserRole.SUPER_ADMIN
        staff_user.is_active = is_active
        staff_user.save(update_fields=[
            'first_name',
            'last_name',
            'username',
            'email',
            'is_staff',
            'is_superuser',
            'is_active',
        ])

        staff_profile.role = next_role
        staff_profile.organization = organization
        staff_profile.phone = str(request.data.get('phone', staff_profile.phone)).strip()
        staff_profile.country_scopes = country_scopes
        staff_profile.state_scopes = state_scopes
        staff_profile.city_scopes = city_scopes
        staff_profile.user_permissions = user_permissions
        staff_profile.must_change_password = must_change_password
        staff_profile.save(update_fields=[
            'role',
            'organization',
            'phone',
            'country_scopes',
            'state_scopes',
            'city_scopes',
            'user_permissions',
            'must_change_password',
        ])

        log_audit(request, 'updated_organization_staff', 'user', staff_user.id, {
            'organization_id': organization.id,
            'role': next_role,
            'country_scopes': country_scopes,
            'state_scopes': state_scopes,
            'city_scopes': city_scopes,
            'user_permissions': user_permissions,
            'must_change_password': must_change_password,
            'is_active': is_active,
        })
        return Response(OrganizationStaffSerializer(staff_user, context={'request': request}).data)


class RegisterSupplierAPIView(APIView):
    def post(self, request):
        email = request.data.get('email', '').strip().lower()
        password = request.data.get('password', '')
        full_name = request.data.get('full_name', '').strip()
        company_name = request.data.get('company_name', '').strip()
        phone = request.data.get('phone', '').strip()
        country_code = str(request.data.get('country_code', '')).strip().upper()
        supplier_kind = str(request.data.get('supplier_kind', 'company')).strip().lower()
        raw_application_levels = request.data.get('application_levels', [])
        raw_country_scopes = request.data.get('country_scopes', [])
        raw_state_scopes = request.data.get('state_scopes', [])
        raw_city_scopes = request.data.get('city_scopes', [])

        if isinstance(raw_application_levels, str):
            try:
                raw_application_levels = parse_json_list(raw_application_levels)
            except Exception:
                raw_application_levels = [part.strip() for part in raw_application_levels.split(',') if part.strip()]
        if isinstance(raw_country_scopes, str):
            try:
                raw_country_scopes = parse_json_list(raw_country_scopes)
            except Exception:
                raw_country_scopes = [part.strip() for part in raw_country_scopes.split(',') if part.strip()]
        if isinstance(raw_state_scopes, str):
            try:
                raw_state_scopes = parse_json_list(raw_state_scopes)
            except Exception:
                raw_state_scopes = [part.strip() for part in raw_state_scopes.split(',') if part.strip()]
        if isinstance(raw_city_scopes, str):
            try:
                raw_city_scopes = parse_json_list(raw_city_scopes)
            except Exception:
                raw_city_scopes = [part.strip() for part in raw_city_scopes.split(',') if part.strip()]

        if country_code and not raw_country_scopes:
            raw_country_scopes = [country_code]

        application_levels = normalize_scope_levels(
            raw_application_levels,
            fallback='country' if raw_country_scopes else 'international',
        )
        country_scopes = normalize_country_scopes(raw_country_scopes, fallback=None)
        state_scopes = normalize_text_scope_values(raw_state_scopes)
        city_scopes = normalize_text_scope_values(raw_city_scopes)

        if supplier_kind not in {'individual', 'company'}:
            return Response({'detail': 'Supplier type must be individual or company.'}, status=status.HTTP_400_BAD_REQUEST)
        if not email or not password or not full_name:
            return Response(
                {'detail': 'Full name, email, password, and supplier type are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if supplier_kind == 'company' and not company_name:
            return Response({'detail': 'Company name is required for company suppliers.'}, status=status.HTTP_400_BAD_REQUEST)
        if not application_levels:
            return Response({'detail': 'Select at least one supplier coverage level.'}, status=status.HTTP_400_BAD_REQUEST)
        if {'country', 'state', 'city'} & set(application_levels) and not country_scopes:
            return Response({'detail': 'Select at least one country when using country, state, or city coverage.'}, status=status.HTTP_400_BAD_REQUEST)
        if 'state' in application_levels and not state_scopes:
            return Response({'detail': 'Select at least one state for state coverage.'}, status=status.HTTP_400_BAD_REQUEST)
        if 'city' in application_levels and not city_scopes:
            return Response({'detail': 'Select at least one city for city coverage.'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(username=email).exists():
            return Response(
                {'detail': 'A user with this email already exists.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        names = full_name.split(maxsplit=1)
        user = User.objects.create_user(
            username=email,
            email=email,
            password=password,
            first_name=names[0],
            last_name=names[1] if len(names) > 1 else '',
        )
        profile = ensure_profile(
            user,
            role=UserRole.SUPPLIER,
            company_name=company_name if supplier_kind == 'company' else '',
            phone=phone,
            supplier_kind=supplier_kind,
        )
        profile.application_levels = application_levels
        profile.country_scopes = country_scopes
        profile.state_scopes = state_scopes
        profile.city_scopes = city_scopes
        profile.organization = None
        profile.supplier_kind = supplier_kind
        profile.company_name = company_name if supplier_kind == 'company' else ''
        profile.save(update_fields=[
            'application_levels',
            'country_scopes',
            'state_scopes',
            'city_scopes',
            'organization',
            'supplier_kind',
            'company_name',
        ])
        token, _ = Token.objects.get_or_create(user=user)
        send_notification_email(
            'Welcome to E-Tender',
            f'Hello {full_name}, your {supplier_kind} supplier account is ready.',
            [email],
        )
        log_audit(request, 'registered_supplier', 'user', user.id,
                  {'email': email, 'company_name': company_name, 'country_scopes': country_scopes, 'state_scopes': state_scopes, 'city_scopes': city_scopes, 'application_levels': application_levels, 'supplier_kind': supplier_kind})
        return Response(
            {'token': token.key, 'user': AuthUserSerializer(
                user, context={'request': request}).data},
            status=status.HTTP_201_CREATED,
        )


class LogoutAPIView(APIView):
    def post(self, request):
        if not request.user.is_authenticated:
            return unauthorized_response()
        log_audit(request, 'logged_out', 'user', request.user.id)
        Token.objects.filter(user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class DashboardOverviewAPIView(APIView):
    def get(self, request):
        denial = validate_roles(
            request,
            [UserRole.SUPER_ADMIN, UserRole.ADMIN,
                UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER, UserRole.COMMITTEE_MEMBER],
        )
        if denial:
            return denial
        log_audit(request, 'viewed_dashboard', 'dashboard', 'overview')
        return Response(build_dashboard_overview(request.user))


class AdminUserInviteAPIView(APIView):
    def post(self, request):
        denial = validate_roles(
            request,
            [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER],
        )
        if denial:
            return denial

        requester_role = get_user_role(request.user)
        role = str(request.data.get('role', '')).strip()
        email = str(request.data.get('email', '')).strip().lower()
        full_name = str(request.data.get('full_name', '')).strip()
        raw_scopes = request.data.get('country_scopes', [])
        raw_state_scopes = request.data.get('state_scopes', [])
        if isinstance(raw_scopes, str):
            raw_scopes = [part.strip()
                          for part in raw_scopes.split(',') if part.strip()]
        if isinstance(raw_state_scopes, str):
            raw_state_scopes = [part.strip()
                                for part in raw_state_scopes.split(',') if part.strip()]
        country_scopes = normalize_country_scopes(raw_scopes, fallback=None)
        state_scopes = normalize_text_scope_values(raw_state_scopes)

        if not email:
            return Response({'detail': 'Email is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if role not in {UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER, UserRole.COMMITTEE_MEMBER}:
            return Response({'detail': 'Invalid role for staff invitation.'}, status=status.HTTP_400_BAD_REQUEST)

        if requester_role == UserRole.SUPER_ADMIN:
            allowed_roles = {UserRole.SUPER_ADMIN, UserRole.ADMIN,
                             UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER, UserRole.COMMITTEE_MEMBER}
        elif requester_role == UserRole.ADMIN:
            allowed_roles = {UserRole.ADMIN,
                             UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER, UserRole.COMMITTEE_MEMBER}
        else:
            allowed_roles = {UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER,
                             UserRole.COMMITTEE_MEMBER}

        if role not in allowed_roles:
            if role == UserRole.SUPER_ADMIN:
                return Response({'detail': 'Only super admins can create super admins.'}, status=status.HTTP_403_FORBIDDEN)
            if role == UserRole.ADMIN:
                return Response({'detail': 'Only super admins and admins can create admins.'}, status=status.HTTP_403_FORBIDDEN)
            return Response({'detail': 'You cannot create that staff role.'}, status=status.HTTP_403_FORBIDDEN)

        creator_scopes = get_user_country_scopes(request.user)
        creator_state_scopes = normalize_text_scope_values(getattr(getattr(request.user, 'profile', None), 'state_scopes', []))
        if requester_role != UserRole.SUPER_ADMIN:
            if country_scopes and not set(country_scopes).issubset(set(creator_scopes)):
                return Response({'detail': 'Country scopes must stay within your assigned countries.'}, status=status.HTTP_403_FORBIDDEN)
            if creator_state_scopes and state_scopes and not {item.lower() for item in state_scopes}.issubset({item.lower() for item in creator_state_scopes}):
                return Response({'detail': 'State scopes must stay within your assigned states.'}, status=status.HTTP_403_FORBIDDEN)
            if not country_scopes:
                country_scopes = creator_scopes
            if not state_scopes:
                state_scopes = creator_state_scopes
        elif role == UserRole.ADMIN and not country_scopes:
            return Response({'detail': 'Super admins must select at least one country for system admins.'}, status=status.HTTP_400_BAD_REQUEST)
        if not country_scopes and not state_scopes:
            return Response({'detail': 'Select at least one country or state scope for the new user.'}, status=status.HTTP_400_BAD_REQUEST)

        if User.objects.filter(email__iexact=email).exists() or User.objects.filter(username__iexact=email).exists():
            return Response({'detail': 'A user with this email already exists.'}, status=status.HTTP_400_BAD_REQUEST)

        raw_permissions = request.data.get('permissions', {})
        if not isinstance(raw_permissions, dict):
            raw_permissions = {}
        organization = get_user_organization(request.user, create_missing=True)
        permission_catalog = get_role_permission_catalog()
        allowed_permission_keys = {
            permission['key']
            for permission in permission_catalog.get('staff_permissions', [])
        }
        role_defaults = get_role_permission_matrix(organization).get(role, {})
        user_permissions = {}
        for key, value in raw_permissions.items():
            if key in allowed_permission_keys and key in role_defaults:
                user_permissions[key] = bool(value)

        user, password, profile = invite_staff_member(
            email=email,
            full_name=full_name,
            role=role,
            country_scopes=country_scopes or creator_scopes,
            state_scopes=state_scopes,
            organization=organization,
            invited_by=request.user,
            user_permissions=user_permissions,
        )
        log_audit(request, 'invited_staff_user', 'user', user.id, {
            'role': role,
            'country_scopes': profile.country_scopes,
            'state_scopes': profile.state_scopes,
            'user_permissions': profile.user_permissions,
        })
        return Response({
            'user': AuthUserSerializer(user, context={'request': request}).data,
            'temporary_password': password,
        }, status=status.HTTP_201_CREATED)


class TenderListCreateAPIView(APIView):
    def get(self, request):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        queryset = scope_tender_queryset(Tender.objects.annotate(total_bids=Count('bids')).prefetch_related(
            'committee_members',
            'documents',
            'document_requirements',
            'lots',
            'awards',
            'awards__milestones',
        ), request.user)
        serializer = TenderOverviewSerializer(
            queryset, many=True, context={'request': request})
        log_audit(request, 'listed_tenders', 'tender', 'all')
        return Response(serializer.data)

    def post(self, request):
        denial = validate_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'manage_tenders', default=True):
            return forbidden_response()

        committee_members = parse_json_list(
            request.data.get('committee_members', '[]'))
        lots_payload = parse_json_list(request.data.get('lots', '[]'))
        document_meta = parse_json_list(
            request.data.get('documents_meta', '[]'))
        submission_requirements = parse_json_list(
            request.data.get('submission_requirements', '[]'))
        scope_states = parse_json_list(request.data.get('scope_states', '[]'))
        scope_cities = parse_json_list(request.data.get('scope_cities', '[]'))
        application_levels = parse_json_list(request.data.get('application_levels', '[]'))
        location_states = parse_json_list(request.data.get('location_states', '[]'))
        location_cities = parse_json_list(request.data.get('location_cities', '[]'))
        location_levels = parse_json_list(request.data.get('location_levels', '[]'))
        country_code = request.data.get('country_code', 'SO')
        reference_number = request.data.get('reference_number') or generate_tender_reference(country_code)
        payload = {
            'title': request.data.get('title'),
            'reference_number': reference_number,
            'sponsoring_department': request.data.get('sponsoring_department'),
            'use_lots': str(request.data.get('use_lots', 'false')).lower() == 'true',
            'country_code': country_code,
            'currency_code': request.data.get('currency_code', 'USD'),
            'timezone_name': request.data.get('timezone_name', 'Africa/Mogadishu'),
            'timezone_offset': request.data.get('timezone_offset', '+03:00'),
            'scope_type': request.data.get('scope_type', TenderScopeType.COUNTRY),
            'scope_states': scope_states,
            'scope_cities': scope_cities,
            'application_levels': application_levels,
            'location_country_code': request.data.get('location_country_code', country_code),
            'location_states': location_states,
            'location_cities': location_cities,
            'location_levels': location_levels,
            'applicant_type': request.data.get('applicant_type', ApplicantType.BOTH),
            'category': request.data.get('category', ''),
            'description': request.data.get('description', ''),
            'submission_requirements': submission_requirements,
            'closing_at': request.data.get('closing_at'),
            'opening_at': request.data.get('opening_at'),
            'auto_notify_committee': str(request.data.get('auto_notify_committee', 'true')).lower() == 'true',
            'is_international': str(request.data.get('is_international', 'false')).lower() == 'true',
            'review_duration_days': request.data.get('review_duration_days', 1),
            'status': request.data.get('status', TenderStatus.DRAFT),
            'extension_enabled': str(request.data.get('extension_enabled', 'false')).lower() == 'true',
        }
        serializer = TenderSerializer(
            data=payload, context={'request': request})
        serializer.is_valid(raise_exception=True)
        tender = serializer.save(
            organization=get_user_organization(request.user, create_missing=True),
            created_by=request.user,
        )
        normalized_requirements = sync_tender_document_requirements(tender, submission_requirements)
        tender.submission_requirements = normalized_requirements
        tender.save(update_fields=['submission_requirements', 'updated_at'])
        sync_committee_members(tender, committee_members)
        for lot_item in lots_payload:
            if not lot_item.get('lot_number') or not lot_item.get('title'):
                continue
            Lot.objects.create(
                tender=tender,
                lot_number=str(lot_item.get('lot_number')).strip(),
                title=str(lot_item.get('title')).strip(),
                description=str(lot_item.get('description', '')).strip(),
            )
        try:
            create_tender_documents(
                tender, request.FILES.getlist('documents'), document_meta)
        except ValueError as exc:
            tender.delete()
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        seed_default_criteria(tender)
        create_tender_version(tender, user=request.user,
                              change_summary='Tender created')
        log_audit(request, 'created_tender', 'tender', tender.id,
                  {'reference_number': tender.reference_number})
        output = TenderStatisticsSerializer(
            tender, context={'request': request})
        return Response(output.data, status=status.HTTP_201_CREATED)


class TenderDetailUpdateAPIView(APIView):
    def patch(self, request, pk):
        denial = validate_admin(request)
        if denial:
            return denial
        tender = get_object_or_404(scope_tender_queryset(
            Tender.objects.all(), request.user), pk=pk)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        can_edit_draft_as_creator = (
            tender.status == TenderStatus.DRAFT and tender.created_by_id == request.user.id
        )
        if not has_permission(request.user, 'edit_tenders', default=True) and not can_edit_draft_as_creator:
            return forbidden_response()
        if tender.status in {TenderStatus.ACTIVE, TenderStatus.CANCELLED, TenderStatus.AWARDED}:
            return Response({'detail': 'Active or completed tenders cannot be edited directly.'}, status=status.HTTP_400_BAD_REQUEST)
        committee_members = None
        if 'committee_members' in request.data:
            committee_members = parse_json_list(request.data.get('committee_members', '[]'))
        lots_payload = None
        if 'lots' in request.data:
            lots_payload = parse_json_list(request.data.get('lots', '[]'))
        document_meta = None
        if 'documents_meta' in request.data:
            document_meta = parse_json_list(request.data.get('documents_meta', '[]'))
        delete_document_ids = None
        if 'delete_document_ids' in request.data:
            delete_document_ids = parse_json_list(request.data.get('delete_document_ids', '[]'))
        payload = {key: value for key, value in request.data.items()}
        if 'submission_requirements' in request.data:
            payload['submission_requirements'] = parse_json_list(request.data.get('submission_requirements', '[]'))
        if 'scope_states' in request.data:
            payload['scope_states'] = parse_json_list(request.data.get('scope_states', '[]'))
        if 'scope_cities' in request.data:
            payload['scope_cities'] = parse_json_list(request.data.get('scope_cities', '[]'))
        if 'application_levels' in request.data:
            payload['application_levels'] = parse_json_list(request.data.get('application_levels', '[]'))
        if 'location_states' in request.data:
            payload['location_states'] = parse_json_list(request.data.get('location_states', '[]'))
        if 'location_cities' in request.data:
            payload['location_cities'] = parse_json_list(request.data.get('location_cities', '[]'))
        if 'location_levels' in request.data:
            payload['location_levels'] = parse_json_list(request.data.get('location_levels', '[]'))
        if 'reference_number' in payload and not payload.get('reference_number'):
            payload['reference_number'] = tender.reference_number
        new_documents = request.FILES.getlist('documents')
        if tender.status != TenderStatus.DRAFT and lots_payload is not None:
            return Response(
                {'detail': 'Lots can only be updated while the tender is in draft.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        serializer = TenderSerializer(
            tender, data=payload, partial=True, context={'request': request})
        serializer.is_valid(raise_exception=True)
        tender = serializer.save()
        if 'submission_requirements' in request.data:
            normalized_requirements = sync_tender_document_requirements(
                tender,
                payload.get('submission_requirements', []),
            )
            tender.submission_requirements = normalized_requirements
            tender.save(update_fields=['submission_requirements', 'updated_at'])
        if committee_members is not None:
            sync_committee_members(tender, committee_members)
        if lots_payload is not None:
            sync_tender_lots(tender, lots_payload)
        if delete_document_ids is not None:
            tender.documents.filter(id__in=delete_document_ids).delete()
        if new_documents:
            try:
                create_tender_documents(tender, new_documents, document_meta or [])
            except ValueError as exc:
                return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        create_tender_version(tender, user=request.user, change_summary=request.data.get(
            'change_summary', 'Tender updated'))
        log_audit(request, 'edited_tender', 'tender', tender.id, {
            'changed_fields': sorted(serializer.validated_data.keys())})
        return Response(TenderStatisticsSerializer(tender, context={'request': request}).data)


class TenderLotListCreateAPIView(APIView):
    def get(self, request, tender_id):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(
            scope_tender_queryset(Tender.objects.prefetch_related('lots'), request.user), pk=tender_id)
        log_audit(request, 'listed_tender_lots', 'tender', tender.id)
        return Response(LotSerializer(tender.lots.all(), many=True).data)

    def post(self, request, tender_id):
        denial = validate_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(scope_tender_queryset(
            Tender.objects.all(), request.user), pk=tender_id)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        payload = {
            'tender': tender.id,
            'lot_number': request.data.get('lot_number', '').strip(),
            'title': request.data.get('title', '').strip(),
            'description': request.data.get('description', '').strip(),
            'estimated_value': request.data.get('estimated_value', 0),
            'status': request.data.get('status', 'open'),
        }
        serializer = LotSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        lot = serializer.save(tender=tender)
        if not tender.use_lots:
            tender.use_lots = True
            tender.save(update_fields=['use_lots', 'updated_at'])
        log_audit(request, 'created_tender_lot', 'lot',
                  lot.id, {'tender_id': tender.id})
        return Response(LotSerializer(lot).data, status=status.HTTP_201_CREATED)


class TenderStartReviewAPIView(APIView):
    def post(self, request, pk):
        denial = validate_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'manage_tenders', default=True):
            return forbidden_response()

        tender = get_object_or_404(
            scope_tender_queryset(Tender.objects.all(), request.user),
            pk=pk,
        )
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        if tender.status != TenderStatus.DRAFT:
            return Response({'detail': 'Only draft tenders can enter review.'}, status=status.HTTP_400_BAD_REQUEST)

        review_duration_days = int(request.data.get('review_duration_days') or tender.review_duration_days or 1)
        review_duration_days = min(max(review_duration_days, 1), 5)
        review_started_at = timezone.now()
        review_deadline_at = review_started_at + timedelta(days=review_duration_days)
        if tender.closing_at and review_deadline_at > tender.closing_at:
            return Response(
                {'detail': 'Review duration cannot continue past the tender closing date.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        tender.review_duration_days = review_duration_days
        tender.review_started_at = review_started_at
        tender.review_deadline_at = review_deadline_at
        tender.status = TenderStatus.REVIEW
        tender.save(update_fields=[
            'review_duration_days',
            'review_started_at',
            'review_deadline_at',
            'status',
            'updated_at',
        ])
        message = (
            f'Tender {tender.reference_number} entered review. '
            f'Review date: {tender.review_deadline_at:%Y-%m-%d %H:%M}.'
        )
        queue_tender_notification(
            tender,
            event_type='tender_review_started',
            subject=f'Review started: {tender.reference_number}',
            message=message,
        )
        if tender.auto_notify_committee:
            tender.committee_members.update(
                is_notified=True,
                notified_at=timezone.now(),
            )
        schedule_review_notifications(tender)
        create_tender_version(tender, user=request.user, change_summary='Tender moved to review')
        log_audit(request, 'started_tender_review', 'tender', tender.id, {
            'review_deadline_at': tender.review_deadline_at.isoformat(),
            'tender_id': tender.id,
        })
        return Response(TenderSerializer(tender, context={'request': request}).data)


class TenderCommitteeResponseAPIView(APIView):
    def post(self, request, pk):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(
            scope_tender_queryset(Tender.objects.prefetch_related('committee_members'), request.user),
            pk=pk,
        )
        member = tender.committee_members.filter(
            Q(user=request.user) | Q(email__iexact=request.user.email)
        ).order_by('-id').first()
        if not member:
            return forbidden_response()

        action_name = str(request.data.get('action', '')).strip().lower()
        reason = str(request.data.get('reason', '')).strip()
        if action_name not in {'accept', 'reject'}:
            return Response({'detail': 'Action must be accept or reject.'}, status=status.HTTP_400_BAD_REQUEST)

        if action_name == 'accept':
            previous_member = member.delegated_from
            member.decision_status = CommitteeDecisionStatus.ACCEPTED
            member.decision_reason = reason
            member.accepted_at = timezone.now()
            if previous_member:
                member.delegated_from = None
                member.save(update_fields=['decision_status', 'decision_reason', 'accepted_at', 'delegated_from'])
                previous_member.delete()
                create_dashboard_notification(
                    recipient=member.email or member.name,
                    event_type='committee_accepted',
                    message=f'You accepted the delegated review assignment for {tender.reference_number}.',
                    payload={
                        'tender_id': tender.id,
                        'reference_number': tender.reference_number,
                        'organization_id': tender.organization_id,
                    },
                )
                notify_tender_creator_action(
                    tender,
                    subject=f'Committee accepted: {tender.reference_number}',
                    event_type='committee_accepted_update',
                    message=f'{member.name} accepted the delegated review assignment for {tender.reference_number}.',
                    actor_user=request.user,
                    actor_email=member.email,
                )
            else:
                member.save(update_fields=['decision_status', 'decision_reason', 'accepted_at'])
                create_dashboard_notification(
                    recipient=member.email or member.name,
                    event_type='committee_accepted',
                    message=f'You accepted the review assignment for {tender.reference_number}.',
                    payload={
                        'tender_id': tender.id,
                        'reference_number': tender.reference_number,
                        'organization_id': tender.organization_id,
                    },
                )
                notify_tender_creator_action(
                    tender,
                    subject=f'Committee accepted: {tender.reference_number}',
                    event_type='committee_accepted_update',
                    message=f'{member.name} accepted the review assignment for {tender.reference_number}.',
                    actor_user=request.user,
                    actor_email=member.email,
                )
            log_audit(request, 'accepted_tender_review', 'tender', tender.id, {'tender_id': tender.id})
            updated_tender = Tender.objects.prefetch_related('committee_members').get(pk=tender.pk)
            return Response(TenderSerializer(updated_tender, context={'request': request}).data)

        delegate_email = str(request.data.get('delegate_email', '')).strip().lower()
        delegate_name = str(request.data.get('delegate_name', '')).strip()
        delegate_role = str(request.data.get('delegate_role') or member.role).strip() or member.role
        if not reason:
            return Response({'detail': 'A rejection reason is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if member.delegated_from_id:
            original_member = member.delegated_from
            original_member.decision_status = CommitteeDecisionStatus.PENDING
            original_member.decision_reason = ''
            original_member.accepted_at = None
            original_member.completed_review_at = None
            original_member.opening_permission_status = OpeningPermissionStatus.PENDING
            original_member.opening_permission_at = None
            original_member.save(update_fields=[
                'decision_status',
                'decision_reason',
                'accepted_at',
                'completed_review_at',
                'opening_permission_status',
                'opening_permission_at',
            ])
            rejected_delegate_name = member.name
            member.delete()
            create_dashboard_notification(
                recipient=original_member.email or original_member.name,
                event_type='delegation_rejected',
                message=(
                    f'{rejected_delegate_name} rejected the delegated review for {tender.reference_number}. '
                    'The assignment has returned to you.'
                ),
                payload={
                    'tender_id': tender.id,
                    'reference_number': tender.reference_number,
                    'organization_id': tender.organization_id,
                },
            )
            notify_tender_creator_action(
                tender,
                subject=f'Committee rejected: {tender.reference_number}',
                event_type='delegation_rejected_update',
                message=(
                    f'{rejected_delegate_name} rejected the delegated review for {tender.reference_number}. '
                    f'The assignment returned to {original_member.name}.'
                ),
                actor_user=request.user,
                actor_email=member.email,
            )
            log_audit(request, 'delegated_member_rejected_tender_review', 'tender', tender.id, {'tender_id': tender.id})
            updated_tender = Tender.objects.prefetch_related('committee_members').get(pk=tender.pk)
            return Response(TenderSerializer(updated_tender, context={'request': request}).data)
        if not delegate_email or not delegate_name:
            return Response({'detail': 'Delegation is required when rejecting a tender review.'}, status=status.HTTP_400_BAD_REQUEST)
        member.decision_status = CommitteeDecisionStatus.REJECTED
        member.decision_reason = reason
        member.save(update_fields=['decision_status', 'decision_reason'])
        delegated_member = tender.committee_members.filter(email__iexact=delegate_email).order_by('-id').first()
        if not delegated_member:
            delegate_user = User.objects.filter(email__iexact=delegate_email).first()
            if not delegate_user:
                creator_scopes = get_user_country_scopes(request.user)
                delegate_user, _, _ = invite_staff_member(
                    email=delegate_email,
                    full_name=delegate_name,
                    role=UserRole.COMMITTEE_MEMBER,
                    country_scopes=creator_scopes or [tender.country_code],
                    organization=tender.organization,
                    invited_by=request.user,
                )
            delegated_member = CommitteeMember.objects.create(
                tender=tender,
                user=delegate_user,
                name=delegate_name,
                email=delegate_email,
                role=delegate_role,
                delegated_from=member,
                is_notified=tender.auto_notify_committee,
                notified_at=timezone.now() if tender.auto_notify_committee else None,
            )
        if delegated_member:
            delegated_member.delegated_from = member
            delegated_member.save(update_fields=['delegated_from'])

        create_dashboard_notification(
            recipient=delegate_email,
            event_type='committee_delegated',
            message=(
                f'{member.name} delegated the review assignment for {tender.reference_number} to you.'
            ),
            payload={
                'tender_id': tender.id,
                'reference_number': tender.reference_number,
                'organization_id': tender.organization_id,
            },
        )
        notify_tender_creator_action(
            tender,
            subject=f'Committee rejected: {tender.reference_number}',
            event_type='committee_rejected_update',
            message=(
                f'{member.name} rejected the review assignment for {tender.reference_number} '
                f'and delegated it to {delegate_name}.'
            ),
            actor_user=request.user,
            actor_email=member.email,
        )
        log_audit(request, 'delegated_tender_review', 'tender', tender.id, {
            'delegate_email': delegate_email,
            'tender_id': tender.id,
        })
        updated_tender = Tender.objects.prefetch_related('committee_members').get(pk=tender.pk)
        return Response(TenderSerializer(updated_tender, context={'request': request}).data)


class TenderCommitteeCompleteReviewAPIView(APIView):
    def post(self, request, pk):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(scope_tender_queryset(Tender.objects.all(), request.user), pk=pk)
        member = get_committee_member_for_user(tender, request.user)
        if not member:
            return forbidden_response()
        if not tender_user_can_complete_review(tender, request.user):
            return Response(
                {'detail': 'Your assigned tender role cannot complete the review stage.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        member.decision_status = CommitteeDecisionStatus.COMPLETED
        member.completed_review_at = timezone.now()
        member.save(update_fields=['decision_status', 'completed_review_at'])
        notify_tender_creator_action(
            tender,
            subject=f'Committee reviewed: {tender.reference_number}',
            event_type='committee_reviewed_update',
            message=f'{member.name} completed the tender review for {tender.reference_number}.',
            actor_user=request.user,
            actor_email=member.email,
        )
        if all_committee_reviews_completed(tender):
            tender.status = TenderStatus.PENDING_APPROVAL
            tender.save(update_fields=['status', 'updated_at'])
            queue_tender_notification(
                tender,
                event_type='review_completed',
                subject=f'Review completed: {tender.reference_number}',
                message=f'All committee reviews are complete for {tender.reference_number}. The tender is ready to send to approval.',
            )
        log_audit(request, 'completed_tender_review', 'tender', tender.id, {'tender_id': tender.id})
        return Response(TenderSerializer(tender, context={'request': request}).data)


class TenderSubmitApprovalAPIView(APIView):
    def post(self, request, pk):
        denial = validate_roles(
            request,
            [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER],
        )
        if denial:
            return denial
        if not has_permission(request.user, 'approve_tenders', default=True):
            return forbidden_response()

        tender = get_object_or_404(scope_tender_queryset(
            Tender.objects.all(), request.user), pk=pk)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        if tender.status not in {TenderStatus.REVIEW, TenderStatus.PENDING_APPROVAL}:
            return Response({'detail': 'Tender must be in review before being sent to approval.'}, status=status.HTTP_400_BAD_REQUEST)
        if not all_committee_reviews_completed(tender):
            return Response({'detail': 'All committee members must complete review before approval.'}, status=status.HTTP_400_BAD_REQUEST)
        tender.status = TenderStatus.PENDING_APPROVAL
        tender.save(update_fields=['status', 'updated_at'])
        create_tender_version(tender, user=request.user,
                              change_summary='Submitted for approval')
        log_audit(request, 'submitted_tender_for_approval',
                  'tender', tender.id, {'tender_id': tender.id})
        return Response(TenderSerializer(tender, context={'request': request}).data)


class TenderApproveAPIView(APIView):
    def post(self, request, pk):
        denial = validate_roles(
            request, [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SOURCE_LEADER])
        if denial:
            return denial
        if not has_permission(request.user, 'approve_tenders', default=True):
            return forbidden_response()

        tender = get_object_or_404(scope_tender_queryset(
            Tender.objects.all(), request.user), pk=pk)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        if tender.status != TenderStatus.PENDING_APPROVAL:
            return Response({'detail': 'Tender must be in send to approval before approval.'}, status=status.HTTP_400_BAD_REQUEST)
        tender.approved_by = request.user
        tender.approved_at = timezone.now()
        tender.save(update_fields=['approved_by', 'approved_at', 'updated_at'])
        create_tender_version(tender, user=request.user,
                              change_summary='Tender approved')
        log_audit(request, 'approved_tender', 'tender', tender.id, {'tender_id': tender.id})
        return Response(TenderSerializer(tender, context={'request': request}).data)


class TenderPublishAPIView(APIView):
    def post(self, request, pk):
        denial = validate_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'publish_tenders', default=True):
            return forbidden_response()

        tender = get_object_or_404(scope_tender_queryset(
            Tender.objects.all(), request.user), pk=pk)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        if tender.status == TenderStatus.PENDING_APPROVAL and not tender.approved_at:
            return Response({'detail': 'Tender must be approved before publishing.'}, status=status.HTTP_400_BAD_REQUEST)
        if tender.status not in {TenderStatus.PENDING_APPROVAL, TenderStatus.ACTIVE}:
            return Response({'detail': 'Only approved tenders can be published.'}, status=status.HTTP_400_BAD_REQUEST)

        tender.status = TenderStatus.ACTIVE
        tender.published_at = timezone.now()
        tender.save(update_fields=['status', 'published_at', 'updated_at'])
        create_tender_version(tender, user=request.user,
                              change_summary='Tender published')
        log_audit(request, 'published_tender', 'tender', tender.id, {'tender_id': tender.id})
        queue_tender_notification(
            tender,
            event_type='tender_published',
            subject=f'Tender Published: {tender.reference_number}',
            message=(
                f'{tender.title} has been published. '
                f'Closing date: {tender.closing_at:%Y-%m-%d %H:%M}. '
                f'Public link: {tender.public_submission_url}'
            ),
        )
        create_dashboard_notification(
            recipient=request.user.email or request.user.username,
            event_type='tender_published',
            message=f'Tender {tender.reference_number} published',
            payload={
                'tender_id': tender.id,
                'organization_id': tender.organization_id,
            },
        )
        schedule_tender_deadline_notifications(tender)
        schedule_evaluation_notifications(tender)
        serializer = TenderStatisticsSerializer(
            tender, context={'request': request})
        return Response(serializer.data)


class TenderCancelAPIView(APIView):
    def post(self, request, pk):
        denial = validate_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(scope_tender_queryset(Tender.objects.all(), request.user), pk=pk)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        if tender.status in {TenderStatus.CANCELLED, TenderStatus.AWARDED}:
            return Response({'detail': 'Tender can no longer be cancelled.'}, status=status.HTTP_400_BAD_REQUEST)
        if timezone.now() >= tender.closing_at:
            return Response({'detail': 'Tender can only be cancelled before the closing time.'}, status=status.HTTP_400_BAD_REQUEST)
        reason = str(request.data.get('reason', '')).strip()
        confirmed = str(request.data.get('confirm', 'false')).lower() == 'true'
        if not confirmed:
            return Response({'detail': 'Cancellation must be confirmed.'}, status=status.HTTP_400_BAD_REQUEST)
        if not reason:
            return Response({'detail': 'Cancellation reason is required.'}, status=status.HTTP_400_BAD_REQUEST)

        tender.status = TenderStatus.CANCELLED
        tender.cancelled_at = timezone.now()
        tender.cancellation_reason = reason
        tender.save(update_fields=['status', 'cancelled_at', 'cancellation_reason', 'updated_at'])
        queue_tender_notification(
            tender,
            event_type='tender_cancelled',
            subject=f'Tender Cancelled: {tender.reference_number}',
            message=f'Tender {tender.reference_number} was cancelled. Reason: {reason}',
        )
        create_tender_version(tender, user=request.user, change_summary='Tender cancelled')
        log_audit(request, 'cancelled_tender', 'tender', tender.id, {'reason': reason, 'tender_id': tender.id})
        return Response(TenderSerializer(tender, context={'request': request}).data)


class TenderExtendAPIView(APIView):
    def post(self, request, pk):
        denial = validate_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'extend_tenders', default=True):
            return forbidden_response()

        tender = get_object_or_404(scope_tender_queryset(Tender.objects.all(), request.user), pk=pk)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        if tender.status != TenderStatus.ACTIVE:
            return Response({'detail': 'Only active tenders can be extended.'}, status=status.HTTP_400_BAD_REQUEST)
        if timezone.now() >= tender.closing_at:
            return Response({'detail': 'Tender extensions are only allowed before the closing time.'}, status=status.HTTP_400_BAD_REQUEST)
        mode = str(request.data.get('mode', 'time')).strip().lower()
        if mode not in {'time', 'scope'}:
            return Response({'detail': 'Choose whether to change time only or time plus supplier scope.'}, status=status.HTTP_400_BAD_REQUEST)
        new_closing_at = request.data.get('closing_at')
        new_opening_at = request.data.get('opening_at')
        reason = str(request.data.get('reason', '')).strip()
        if not new_closing_at or not new_opening_at:
            return Response({'detail': 'New closing and opening times are required.'}, status=status.HTTP_400_BAD_REQUEST)
        parsed_closing_at = parse_datetime(new_closing_at)
        if not parsed_closing_at:
            return Response({'detail': 'A valid closing date is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if timezone.is_naive(parsed_closing_at):
            parsed_closing_at = timezone.make_aware(parsed_closing_at, timezone.get_current_timezone())
        if parsed_closing_at <= tender.closing_at:
            return Response({'detail': 'Extended closing time must be later than the current closing time.'}, status=status.HTTP_400_BAD_REQUEST)
        tender_payload = {
            'closing_at': new_closing_at,
            'opening_at': new_opening_at,
        }
        if mode == 'scope':
            tender_payload.update({
                'country_code': request.data.get('country_code', tender.country_code),
                'is_international': str(request.data.get('is_international', tender.is_international)).lower() == 'true',
                'scope_type': request.data.get('scope_type', tender.scope_type),
                'application_levels': parse_json_list(request.data.get('application_levels', tender.application_levels)),
                'scope_states': parse_json_list(request.data.get('scope_states', tender.scope_states)),
                'scope_cities': parse_json_list(request.data.get('scope_cities', tender.scope_cities)),
            })
        tender_serializer = TenderSerializer(
            tender,
            data=tender_payload,
            partial=True,
            context={'request': request},
        )
        tender_serializer.is_valid(raise_exception=True)
        tender = tender_serializer.save(
            is_extended=True,
            extension_reason=reason,
            extension_updated_at=timezone.now(),
        )
        files = request.FILES.getlist('documents')
        if files:
            create_tender_documents(
                tender,
                files,
                [{'label': file_obj.name, 'document_kind': 'extension'} for file_obj in files],
            )
        queue_tender_notification(
            tender,
            event_type='tender_extended',
            subject=f'Tender Extended: {tender.reference_number}',
            message=(
                f'Tender {tender.reference_number} was extended. '
                f'New close time: {tender.closing_at:%Y-%m-%d %H:%M}.'
            ),
        )
        schedule_tender_deadline_notifications(tender)
        schedule_evaluation_notifications(tender)
        create_tender_version(tender, user=request.user, change_summary='Tender extended')
        log_audit(request, 'extended_tender', 'tender', tender.id, {'reason': reason, 'tender_id': tender.id})
        return Response(TenderSerializer(tender, context={'request': request}).data)


class TenderRepublishAPIView(APIView):
    def post(self, request, pk):
        denial = validate_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'republish_tenders', default=True):
            return forbidden_response()

        tender = get_object_or_404(scope_tender_queryset(Tender.objects.prefetch_related('bids', 'awards', 'lots'), request.user), pk=pk)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        if tender.status != TenderStatus.NO_AWARDED:
            return Response({'detail': 'Only tenders locked as no awarded can be republished.'}, status=status.HTTP_400_BAD_REQUEST)
        if tender.awards.exists():
            return Response({'detail': 'Republish is only available when no bid has been awarded.'}, status=status.HTTP_400_BAD_REQUEST)

        mode = str(request.data.get('mode', 'time')).strip().lower()
        if mode not in {'time', 'scope'}:
            return Response({'detail': 'Select either time only or time plus supplier scope.'}, status=status.HTTP_400_BAD_REQUEST)

        new_closing_at = request.data.get('closing_at')
        new_opening_at = request.data.get('opening_at')
        if not new_closing_at or not new_opening_at:
            return Response({'detail': 'New closing and opening times are required.'}, status=status.HTTP_400_BAD_REQUEST)

        parsed_closing_at = parse_datetime(new_closing_at)
        parsed_opening_at = parse_datetime(new_opening_at)
        if not parsed_closing_at or not parsed_opening_at:
            return Response({'detail': 'Please provide valid closing and opening date values.'}, status=status.HTTP_400_BAD_REQUEST)
        if timezone.is_naive(parsed_closing_at):
            parsed_closing_at = timezone.make_aware(parsed_closing_at, timezone.get_current_timezone())
        if timezone.is_naive(parsed_opening_at):
            parsed_opening_at = timezone.make_aware(parsed_opening_at, timezone.get_current_timezone())
        if parsed_closing_at <= timezone.now():
            return Response({'detail': 'Republished closing time must be in the future.'}, status=status.HTTP_400_BAD_REQUEST)
        if parsed_opening_at <= parsed_closing_at:
            return Response({'detail': 'Republished opening time must be later than the closing time.'}, status=status.HTTP_400_BAD_REQUEST)

        scope_updates = {}
        previous_bids = list(tender.bids.select_related('supplier').all())
        if mode == 'scope':
            application_levels = parse_json_list(request.data.get('application_levels', tender.application_levels))
            scope_states = parse_json_list(request.data.get('scope_states', tender.scope_states))
            scope_cities = parse_json_list(request.data.get('scope_cities', tender.scope_cities))
            scope_updates = {
                'country_code': str(request.data.get('country_code', tender.country_code)).strip().upper() or tender.country_code,
                'is_international': str(request.data.get('is_international', tender.is_international)).lower() == 'true',
                'scope_type': request.data.get('scope_type', tender.scope_type),
                'application_levels': normalize_scope_levels(
                    application_levels,
                    fallback='international' if str(request.data.get('is_international', tender.is_international)).lower() == 'true' else request.data.get('scope_type', tender.scope_type),
                ),
                'scope_states': normalize_text_scope_values(scope_states),
                'scope_cities': normalize_text_scope_values(scope_cities),
            }
            if not scope_updates['application_levels']:
                return Response({'detail': 'Select at least one supplier application level.'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            tender.bids.all().delete()
            if tender.lots.exists():
                tender.lots.update(status=LotStatus.OPEN)
            tender.committee_members.update(
                opening_permission_status=OpeningPermissionStatus.PENDING,
                opening_permission_at=None,
            )
            tender.review_started_at = None
            tender.review_deadline_at = None
            for key, value in scope_updates.items():
                setattr(tender, key, value)
            tender.closing_at = parsed_closing_at
            tender.opening_at = parsed_opening_at
            tender.status = TenderStatus.ACTIVE
            tender.published_at = timezone.now()
            tender.is_republished = True
            tender.republish_count = (tender.republish_count or 0) + 1
            tender.republish_mode = mode
            tender.republished_at = timezone.now()
            tender.no_award_notified_at = None
            tender.save()
        notify_tender_republished(tender, previous_bids, mode)
        schedule_tender_deadline_notifications(tender)
        schedule_evaluation_notifications(tender)
        create_tender_version(tender, user=request.user, change_summary=f'Tender republished ({mode})')
        log_audit(request, 'republished_tender', 'tender', tender.id, {'mode': mode, 'tender_id': tender.id})
        return Response(TenderSerializer(tender, context={'request': request}).data)


class TenderCommitteeOpenPermissionAPIView(APIView):
    def post(self, request, pk):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(scope_tender_queryset(Tender.objects.all(), request.user), pk=pk)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        member = get_committee_member_for_user(tender, request.user)
        if not member:
            return forbidden_response()
        if not tender_user_can_grant_opening_permission(tender, request.user):
            return Response(
                {'detail': 'Your assigned tender role cannot grant opening permission.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        approved = str(request.data.get('approved', 'true')).lower() == 'true'
        member.opening_permission_status = OpeningPermissionStatus.GRANTED if approved else OpeningPermissionStatus.REJECTED
        member.opening_permission_at = timezone.now()
        member.save(update_fields=['opening_permission_status', 'opening_permission_at'])
        log_audit(request, 'updated_open_permission', 'tender', tender.id, {
            'approved': approved,
            'tender_id': tender.id,
        })
        return Response(TenderSerializer(tender, context={'request': request}).data)


class TenderOpenNextBidAPIView(APIView):
    def post(self, request, pk):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'evaluate_bids', default=True):
            return forbidden_response()

        tender = get_object_or_404(scope_tender_queryset(Tender.objects.prefetch_related('bids'), request.user), pk=pk)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        if not tender_user_can_open_bids(tender, request.user):
            return Response(
                {'detail': 'Your tender role cannot open bids for evaluation.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        review_denial = opening_actions_denial(
            tender,
            award_message='Tender opening is only available after the opening time is reached.',
        )
        if review_denial:
            return review_denial
        award_lock_denial = awarded_tender_lock_denial(tender)
        if award_lock_denial:
            return award_lock_denial
        if not all_open_permissions_granted(tender):
            return Response({'detail': 'All required committee members must grant opening permission first.'}, status=status.HTTP_400_BAD_REQUEST)

        unlock_all_lots = str(request.data.get('all_lots', 'false')).lower() == 'true'
        lot = None
        if request.data.get('lot'):
            lot = get_object_or_404(Lot, pk=request.data.get('lot'), tender=tender)

        opened_bids = []
        if unlock_all_lots and resolve_lot_enabled(tender):
            for lot_item in tender.lots.order_by('lot_number', 'id'):
                opened_bids.extend(
                    list(tender.bids.filter(lot=lot_item, is_open_for_evaluation=False, evaluation__isnull=True).order_by('submitted_at', 'id'))
                )
        else:
            active_scope = tender.bids
            if lot is not None:
                active_scope = active_scope.filter(lot=lot)
            active_open_bid = active_scope.filter(is_open_for_evaluation=True, evaluation__isnull=True).exists()
            if active_open_bid:
                return Response({'detail': 'Finish the currently open bid before unlocking the next one.'}, status=status.HTTP_400_BAD_REQUEST)
            if lot is not None:
                opened_bids.extend(
                    list(active_scope.filter(is_open_for_evaluation=False, evaluation__isnull=True).order_by('submitted_at', 'id'))
                )
            else:
                bid = next_bid_for_evaluation(tender)
                if bid:
                    opened_bids.append(bid)

        if not opened_bids:
            return Response({'detail': 'All selected bids have already been evaluated or are already open.'}, status=status.HTTP_400_BAD_REQUEST)

        for bid in opened_bids:
            bid.is_open_for_evaluation = True
            bid.encrypted_until_opening = False
            bid.opened_at = timezone.now()
            bid.opened_by = request.user
            bid.save(update_fields=['is_open_for_evaluation', 'encrypted_until_opening', 'opened_at', 'opened_by'])
        if tender.status != TenderStatus.EVALUATION:
            tender.status = TenderStatus.EVALUATION
            tender.save(update_fields=['status', 'updated_at'])
        queue_tender_notification(
            tender,
            event_type='bid_opened',
            subject=f'Bid opened: {tender.reference_number}',
            message=f'{len(opened_bids)} bid(s) are now unlocked for evaluation.',
            include_email=False,
        )
        for bid in opened_bids:
            log_audit(request, 'opened_bid_for_evaluation', 'bid', bid.id, {'tender_id': tender.id})
        return Response({
            'tender': TenderSerializer(tender, context={'request': request}).data,
            'bid': BidSerializer(opened_bids[0]).data,
            'bids': BidSerializer(opened_bids, many=True).data,
        })


class TenderStatisticsAPIView(APIView):
    def get(self, request, pk):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(
            scope_tender_queryset(Tender.objects.prefetch_related(
                'committee_members',
                'documents',
                'document_requirements',
                'lots',
                'awards',
                'awards__milestones',
                'bids__documents',
                'bids__evaluation',
                'complaints',
            ), request.user),
            pk=pk,
        )
        serializer = TenderStatisticsSerializer(
            tender, context={'request': request})
        log_audit(request, 'viewed_tender_statistics', 'tender', tender.id)
        return Response(serializer.data)


class TenderVersionListAPIView(APIView):
    def get(self, request, pk):
        denial = validate_roles(
            request,
            [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.PROCUREMENT_OFFICER,
                UserRole.COMMITTEE_MEMBER, UserRole.SUPPLIER],
        )
        if denial:
            return denial

        tender = get_object_or_404(scope_tender_queryset(
            Tender.objects.all(), request.user), pk=pk)
        versions = tender.versions.all()
        log_audit(request, 'viewed_tender_versions', 'tender', tender.id)
        return Response(TenderVersionSerializer(versions, many=True).data)


class PublicTenderDetailAPIView(APIView):
    def get(self, request, slug):
        tender = get_object_or_404(
            scope_public_tender_queryset_for_request(
                Tender.objects.prefetch_related(
                    'documents',
                    'document_requirements',
                    'lots',
                    'awards',
                    'awards__milestones',
                ),
                request,
            ),
            public_slug=slug,
        )
        if request.user.is_authenticated and get_user_role(request.user) == UserRole.SUPPLIER:
            if not supplier_can_view_tender_workflow(tender, request.user):
                return forbidden_response()
        serializer = PublicTenderSerializer(
            tender, context={'request': request})
        log_audit(request, 'viewed_public_tender',
                  'tender', tender.id, {'slug': slug})
        return Response(serializer.data)


class PublicTenderListAPIView(APIView):
    def get(self, request):
        queryset = Tender.objects.prefetch_related(
            'documents',
            'document_requirements',
            'lots',
            'awards',
            'awards__milestones',
        )
        if request.user.is_authenticated and get_user_role(request.user) == UserRole.SUPPLIER:
            queryset = queryset.filter(
                Q(status=TenderStatus.ACTIVE) | Q(bids__supplier=request.user)
            ).distinct()
            tenders = [
                tender for tender in scope_public_tender_queryset_for_request(queryset, request)
                if supplier_can_view_tender_workflow(tender, request.user)
            ]
        else:
            tenders = list(scope_public_tender_queryset_for_request(
                queryset.filter(status=TenderStatus.ACTIVE),
                request,
            ))
        log_audit(request, 'listed_public_tenders', 'tender', 'public')
        return Response(PublicTenderSerializer(tenders, many=True, context={'request': request}).data)


class PublicAwardListAPIView(APIView):
    def get(self, request):
        awards = scope_public_award_queryset_for_request(
            Award.objects.select_related('tender', 'winning_bid', 'lot').filter(
                Q(tender__status=TenderStatus.AWARDED) | Q(lot__status=LotStatus.AWARDED),
            ),
            request,
        )
        log_audit(request, 'listed_public_awards', 'award', 'public')
        return Response(AwardSerializer(awards, many=True).data)


class PublicTenderBidSubmitAPIView(APIView):
    def post(self, request, slug):
        denial = validate_supplier(request)
        if denial:
            return denial

        tender = get_object_or_404(Tender, public_slug=slug)
        if not tender_is_accessible_by_user(tender, request.user):
            return forbidden_response()
        if not tender.submission_open:
            return Response(
                {'detail': 'This supplier link is no longer accepting bids.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if tender.status == TenderStatus.CANCELLED:
            return Response({'detail': 'This tender was cancelled and is no longer public.'}, status=status.HTTP_400_BAD_REQUEST)
        can_apply, apply_reason = supplier_can_apply_to_tender(tender, request.user)
        if not can_apply:
            return Response({'detail': apply_reason}, status=status.HTTP_400_BAD_REQUEST)
        lots = [None]
        if resolve_lot_enabled(tender):
            raw_lots = request.data.get('lots')
            if raw_lots:
                lot_ids = parse_json_list(raw_lots)
            else:
                lot_ids = [request.data.get('lot')] if request.data.get('lot') else []
            lot_ids = [str(lot_id).strip() for lot_id in lot_ids if str(lot_id).strip()]
            if not lot_ids:
                return Response(
                    {'lot': 'Please select at least one lot you are bidding for.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            lots = list(Lot.objects.filter(pk__in=lot_ids, tender=tender))
            if len(lots) != len(set(lot_ids)):
                return Response({'lot': 'One or more selected lots are invalid.'}, status=status.HTTP_400_BAD_REQUEST)
            closed_lots = [lot.lot_number for lot in lots if lot.status != LotStatus.OPEN]
            if closed_lots:
                return Response(
                    {'lot': f'These lots are not open for new bid submissions: {", ".join(closed_lots)}.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            duplicate_lots = list(
                Bid.objects.filter(tender=tender, supplier=request.user, lot__in=lots)
                .select_related('lot')
                .values_list('lot__lot_number', flat=True)
            )
            if duplicate_lots:
                return Response(
                    {'detail': f'You have already applied to these lots: {", ".join(duplicate_lots)}.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            existing_bid = Bid.objects.filter(tender=tender, supplier=request.user, lot__isnull=True).order_by('submitted_at', 'id').first()
            if existing_bid:
                return Response(
                    {
                        'detail': 'You have already applied to this tender.',
                        'bid_id': existing_bid.id,
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        profile = getattr(request.user, 'profile', None)
        company_name = request.data.get('company_name', '').strip() or getattr(
            profile, 'company_name', '') or (request.user.get_full_name() or request.user.username)
        contact_email = request.data.get('contact_email', '').strip() or request.user.email
        contact_phone = request.data.get('contact_phone', '').strip() or getattr(profile, 'phone', '')
        document_meta = parse_json_list(
            request.data.get('documents_meta', '[]'))
        document_validation = validate_required_bid_documents(tender, document_meta)
        if document_validation:
            return document_validation

        created_bids = []
        with transaction.atomic():
            for lot in lots:
                bid = Bid.objects.create(
                    tender=tender,
                    lot=lot,
                    supplier=request.user,
                    company_name=company_name,
                    contact_email=contact_email,
                    contact_phone=contact_phone,
                    status=BidStatus.SUBMITTED,
                )
                try:
                    create_bid_documents(bid, request.FILES.getlist('documents'), document_meta)
                except ValueError as exc:
                    raise DRFValidationError({'detail': str(exc)})
                created_bids.append(bid)

        bid_references = ', '.join(bid.bid_reference for bid in created_bids)
        send_notification_email(
            f'Bid Submitted: {tender.reference_number}',
            (
                f'Thank you. Your bid for {tender.title} has been received.\n'
                f'Bid reference(s): {bid_references}\n'
                f'Submission time: {created_bids[0].submitted_at:%Y-%m-%d %H:%M}'
            ),
            [contact_email],
        )
        send_notification_email(
            f'New Supplier Bid: {tender.reference_number}',
            (
                f'New supplier bid submission(s) have been received.\n'
                f'Company: {company_name}\n'
                f'Bid reference(s): {bid_references}'
            ),
            list(tender.committee_members.values_list('email', flat=True)),
        )
        for bid in created_bids:
            create_sms_placeholder(
                recipient=bid.contact_phone,
                event_type='bid_submitted',
                message=f'Bid {bid.bid_reference} submitted for {tender.reference_number}',
                payload={'bid_id': bid.id},
            )
            log_audit(request, 'submitted_bid', 'bid', bid.id,
                      {
                          'tender': tender.reference_number,
                          'organization_id': tender.organization_id,
                          'lot_number': bid.lot.lot_number if bid.lot else '',
                      })

        data = BidSerializer(created_bids[0], context={'request': request}).data
        if len(created_bids) > 1:
            data['bids'] = BidSerializer(created_bids, many=True, context={'request': request}).data
        return Response(data, status=status.HTTP_201_CREATED)


class SupplierDashboardAPIView(APIView):
    def get(self, request):
        denial = validate_supplier(request)
        if denial:
            return denial

        bids = Bid.objects.filter(supplier=request.user).select_related('tender', 'lot').prefetch_related(
            'documents',
            'evaluation',
            'tender__awards',
            'tender__awards__milestones',
        ).order_by('-submitted_at')
        log_audit(request, 'viewed_supplier_dashboard',
                  'supplier', request.user.id)
        return Response(
            {
                'user': AuthUserSerializer(request.user, context={'request': request}).data,
                'bids': SupplierBidSerializer(bids, many=True, context={'request': request}).data,
            }
        )


class BidDetailAPIView(APIView):
    def get(self, request, pk):
        if not request.user.is_authenticated:
            return unauthorized_response()

        bid = get_object_or_404(Bid.objects.select_related(
            'tender', 'supplier', 'lot').prefetch_related(
                'documents',
                'evaluation',
                'tender__awards',
                'tender__awards__milestones',
            ), pk=pk)
        role = get_user_role(request.user)
        privileged = {UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.SOURCE_LEADER,
                      UserRole.PROCUREMENT_OFFICER, UserRole.COMMITTEE_MEMBER}
        if role not in privileged and bid.supplier_id != request.user.id:
            return forbidden_response()
        if role in privileged:
            if not tender_is_accessible_by_user(bid.tender, request.user):
                return forbidden_response()
            if bid.tender.submission_open:
                return Response(
                    {'detail': 'Bid details are available after the tender closes.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if bid.encrypted_until_opening and timezone.now() < bid.tender.opening_at:
                return Response(
                    {'detail': 'Bid contents are sealed until the opening time.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if not bid.is_open_for_evaluation and not BidEvaluation.objects.filter(bid=bid).exists():
                return Response(
                    {'detail': 'This bid is locked until it becomes the next evaluation item.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        serializer = BidSerializer(bid)
        log_audit(request, 'viewed_bid', 'bid', bid.id,
                  {'bid_reference': bid.bid_reference})
        tender_data = PublicTenderSerializer(bid.tender, context={'request': request}).data
        bid_award = None
        for award in bid.tender.awards.all():
            if award.winning_bid_id != bid.id:
                continue
            if bid.lot_id and award.lot_id == bid.lot_id:
                bid_award = award
                break
            if not bid.lot_id and award.lot_id is None:
                bid_award = award
                break
        tender_data['award'] = AwardSerializer(bid_award, context={'request': request}).data if bid_award else None
        return Response(
            {
                'bid': serializer.data,
                'tender': tender_data,
            }
        )


class BidDocumentsArchiveAPIView(APIView):
    def get(self, request, pk):
        if not request.user.is_authenticated:
            return unauthorized_response()

        bid = get_object_or_404(Bid.objects.select_related(
            'tender', 'supplier', 'lot').prefetch_related('documents'), pk=pk)
        role = get_user_role(request.user)
        privileged = {UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.SOURCE_LEADER,
                      UserRole.PROCUREMENT_OFFICER, UserRole.COMMITTEE_MEMBER}
        if role not in privileged and bid.supplier_id != request.user.id:
            return forbidden_response()
        if role in privileged and not tender_is_accessible_by_user(bid.tender, request.user):
            return forbidden_response()
        lock_denial = archive_download_denial(bid.tender, bid=bid)
        if lock_denial:
            return lock_denial

        archive_name = f"{slugify(bid.tender.title) or 'tender'}-{slugify(supplier_archive_name(bid)) or 'supplier'}-documents.zip"
        return build_bid_documents_archive_response([bid], archive_name)


class TenderBidDocumentsArchiveAPIView(APIView):
    def get(self, request, pk):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(
            scope_tender_queryset(
                Tender.objects.prefetch_related('bids__documents').select_related('organization'),
                request.user,
            ),
            pk=pk,
        )
        lock_denial = archive_download_denial(tender)
        if lock_denial:
            return lock_denial

        bids = tender.bids.select_related('supplier', 'lot').prefetch_related('documents').order_by('lot__lot_number', 'company_name', 'submitted_at')
        archive_name = f"{slugify(tender.title) or 'tender'}-all-bid-documents.zip"
        response = build_bid_documents_archive_response(bids, archive_name)
        log_audit(request, 'downloaded_tender_bid_documents', 'tender', tender.id, {'tender_id': tender.id})
        return response


class TenderLotBidDocumentsArchiveAPIView(APIView):
    def get(self, request, pk, lot_id):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(
            scope_tender_queryset(
                Tender.objects.prefetch_related('bids__documents').select_related('organization'),
                request.user,
            ),
            pk=pk,
        )
        lot = get_object_or_404(Lot, pk=lot_id, tender=tender)
        lock_denial = archive_download_denial(tender, lot=lot)
        if lock_denial:
            return lock_denial

        bids = tender.bids.filter(lot=lot).select_related('supplier', 'lot').prefetch_related('documents').order_by('company_name', 'submitted_at')
        archive_name = f"{slugify(tender.title) or 'tender'}-{slugify(lot.lot_number) or 'lot'}-bid-documents.zip"
        response = build_bid_documents_archive_response(bids, archive_name)
        log_audit(request, 'downloaded_lot_bid_documents', 'lot', lot.id, {'tender_id': tender.id, 'lot_id': lot.id})
        return response


class BidEvaluationUpsertAPIView(APIView):
    def post(self, request, pk):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'evaluate_bids', default=True):
            return forbidden_response()

        bid = get_object_or_404(Bid.objects.select_related('tender', 'supplier', 'lot'), pk=pk)
        if not tender_is_accessible_by_user(bid.tender, request.user):
            return forbidden_response()
        review_denial = opening_actions_denial(
            bid.tender,
            award_message='Bids cannot be evaluated until the opening time is reached.',
        )
        if review_denial:
            return review_denial
        award_lock_denial = awarded_tender_lock_denial(bid.tender)
        if award_lock_denial:
            return award_lock_denial
        lot_lock_denial = awarded_lot_lock_denial(bid)
        if lot_lock_denial:
            return lot_lock_denial
        existing_evaluation = BidEvaluation.objects.filter(bid=bid).first()
        if existing_evaluation:
            return Response(
                {'detail': 'This bid has already been evaluated. Use the bid status action instead.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not bid.is_open_for_evaluation:
            return Response({'detail': 'Unlock this bid from the evaluation queue before scoring it.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            compliance_score = int(request.data.get('compliance_score', ''))
            technical_score = int(request.data.get('technical_score', ''))
            financial_score = int(request.data.get('financial_score', ''))
        except (TypeError, ValueError):
            return Response(
                {'detail': 'Compliance, technical, and financial scores are required numeric values between 0 and 100.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        for value in [compliance_score, technical_score, financial_score]:
            if value < 0 or value > 100:
                return Response(
                    {'detail': 'Scores must be numeric values between 0 and 100.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        recommendation = request.data.get(
            'recommendation', EvaluationRecommendation.UNDER_REVIEW)
        if recommendation not in EvaluationRecommendation.values:
            return Response(
                {'detail': 'Invalid recommendation value.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        notes = str(request.data.get('notes', '')).strip()
        if not notes:
            return Response({'detail': 'Evaluation notes are required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not request.FILES.get('evaluated_file'):
            return Response({'detail': 'An evaluated file is required.'}, status=status.HTTP_400_BAD_REQUEST)

        evaluated_file = request.FILES.get('evaluated_file')
        evaluation, _ = BidEvaluation.objects.update_or_create(
            bid=bid,
            defaults={
                'evaluated_by': request.user,
                'compliance_score': compliance_score,
                'technical_score': technical_score,
                'financial_score': financial_score,
                'weighted_score': round((compliance_score + technical_score + financial_score) / 3, 2),
                'recommendation': recommendation,
                'notes': notes,
                'evaluated_file': evaluated_file or getattr(existing_evaluation, 'evaluated_file', None),
            },
        )
        if bid.is_open_for_evaluation:
            bid.is_open_for_evaluation = False
            bid.save(update_fields=['is_open_for_evaluation'])
        bid.refresh_from_db()

        supplier_recipient = bid.supplier.email if bid.supplier and bid.supplier.email else bid.contact_email
        evaluation_message = (
            f'Your bid {bid.bid_reference} for {bid.tender.title} has been evaluated.\n'
            f'Compliance score: {evaluation.compliance_score}\n'
            f'Technical score: {evaluation.technical_score}\n'
            f'Financial score: {evaluation.financial_score}\n'
            f'Total score: {evaluation.total_score}\n'
            f'Recommendation: {evaluation.recommendation.replace("_", " ")}\n'
            f'Notes: {evaluation.notes or "No additional notes."}'
        )
        if supplier_recipient:
            create_dashboard_notification(
                recipient=supplier_recipient,
                event_type='bid_evaluated',
                message=evaluation_message,
                payload={
                    'bid_id': bid.id,
                    'tender_id': bid.tender_id,
                    'bid_reference': bid.bid_reference,
                    'compliance_score': evaluation.compliance_score,
                    'technical_score': evaluation.technical_score,
                    'financial_score': evaluation.financial_score,
                    'total_score': float(evaluation.total_score),
                    'recommendation': evaluation.recommendation,
                },
            )
            send_notification_email(
                f'Bid Evaluation: {bid.bid_reference}',
                evaluation_message,
                [supplier_recipient],
            )
        maybe_finalize_tender_no_award(bid.tender, actor=request.user)
        log_audit(request, 'evaluated_bid', 'bid', bid.id,
                  {'recommendation': recommendation, 'tender_id': bid.tender_id})

        return Response(
            {
                'bid': BidSerializer(bid).data,
                'evaluation': BidEvaluationSerializer(evaluation).data,
            }
        )


class BidStatusUpdateAPIView(APIView):
    def post(self, request, pk):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'evaluate_bids', default=True):
            return forbidden_response()

        bid = get_object_or_404(Bid.objects.select_related('tender', 'supplier', 'evaluation', 'lot'), pk=pk)
        if not tender_is_accessible_by_user(bid.tender, request.user):
            return forbidden_response()
        review_denial = opening_actions_denial(
            bid.tender,
            award_message='Bids cannot be updated until the opening time is reached.',
        )
        if review_denial:
            return review_denial
        award_lock_denial = awarded_tender_lock_denial(bid.tender)
        if award_lock_denial:
            return award_lock_denial
        lot_lock_denial = awarded_lot_lock_denial(bid)
        if lot_lock_denial:
            return lot_lock_denial
        if not bid.evaluation:
            return Response({'detail': 'Evaluate the bid before changing its status.'}, status=status.HTTP_400_BAD_REQUEST)

        new_status = str(request.data.get('status', '')).strip().lower()
        if new_status not in BidStatus.values:
            return Response({'detail': 'Invalid bid status.'}, status=status.HTTP_400_BAD_REQUEST)

        bid.status = new_status
        bid.save(update_fields=['status'])
        maybe_finalize_tender_no_award(bid.tender, actor=request.user)
        log_audit(request, 'updated_bid_status', 'bid', bid.id, {'status': new_status, 'tender_id': bid.tender_id})
        return Response({
            'bid': BidSerializer(bid).data,
            'evaluation': BidEvaluationSerializer(bid.evaluation).data,
        })


class EvaluationCriteriaListCreateAPIView(APIView):
    def get(self, request, tender_id):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(Tender, pk=tender_id)
        log_audit(request, 'listed_evaluation_criteria', 'tender', tender.id)
        return Response(EvaluationCriteriaSerializer(tender.criteria.all(), many=True).data)

    def post(self, request, tender_id):
        denial = validate_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(Tender, pk=tender_id)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        payload = {
            'tender': tender.id,
            'name': request.data.get('name', '').strip(),
            'weight': request.data.get('weight', 0),
            'max_score': request.data.get('max_score', 100),
            'display_order': request.data.get('display_order', 1),
        }
        serializer = EvaluationCriteriaSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        criterion = serializer.save()
        create_tender_version(tender, user=request.user,
                              change_summary=f'Added criterion: {criterion.name}')
        log_audit(request, 'added_evaluation_criterion',
                  'criterion', criterion.id)
        return Response(EvaluationCriteriaSerializer(criterion).data, status=status.HTTP_201_CREATED)


class BidCriterionScoreUpsertAPIView(APIView):
    def post(self, request, bid_id, criterion_id):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'evaluate_bids', default=True):
            return forbidden_response()

        bid = get_object_or_404(
            Bid.objects.select_related('tender', 'lot'), pk=bid_id)
        if not tender_is_accessible_by_user(bid.tender, request.user):
            return forbidden_response()
        review_denial = opening_actions_denial(
            bid.tender,
            award_message='Bid scoring is available after the opening time.',
        )
        if review_denial:
            return review_denial
        award_lock_denial = awarded_tender_lock_denial(bid.tender)
        if award_lock_denial:
            return award_lock_denial
        lot_lock_denial = awarded_lot_lock_denial(bid)
        if lot_lock_denial:
            return lot_lock_denial
        if BidEvaluation.objects.filter(bid=bid).exists():
            return Response({'detail': 'This bid has already been evaluated and cannot be scored again.'}, status=status.HTTP_400_BAD_REQUEST)
        if not bid.is_open_for_evaluation:
            return Response({'detail': 'Unlock this bid from the evaluation queue before scoring it.'}, status=status.HTTP_400_BAD_REQUEST)
        criterion = get_object_or_404(bid.tender.criteria, pk=criterion_id)
        try:
            score_value = float(request.data.get('score', 0))
        except (TypeError, ValueError):
            return Response({'detail': 'Score must be numeric.'}, status=status.HTTP_400_BAD_REQUEST)

        if score_value < 0 or score_value > criterion.max_score:
            return Response(
                {'detail': f'Score must be between 0 and {criterion.max_score}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        score, _ = BidCriterionScore.objects.update_or_create(
            bid=bid,
            criterion=criterion,
            evaluator=request.user,
            defaults={
                'score': score_value,
                'comments': request.data.get('comments', '').strip(),
            },
        )
        evaluation = upsert_evaluation_from_criteria(bid, request.user)
        if evaluation:
            bid.refresh_from_db()
        maybe_finalize_tender_no_award(bid.tender, actor=request.user)

        log_audit(request, 'scored_bid_criterion', 'bid', bid.id, {
                  'criterion_id': criterion.id, 'score': score_value})
        return Response(
            {
                'score': BidCriterionScoreSerializer(score).data,
                'evaluation': BidEvaluationSerializer(evaluation).data if evaluation else None,
            }
        )


class AwardUpsertAPIView(APIView):
    def post(self, request, tender_id):
        denial = validate_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(scope_tender_queryset(
            Tender.objects.all(), request.user), pk=tender_id)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        award_denial = opening_actions_denial(tender)
        if award_denial:
            return award_denial
        lot = None
        if resolve_lot_enabled(tender):
            lot_id = request.data.get('lot')
            if not lot_id:
                return Response({'lot': 'Select the lot to award.'}, status=status.HTTP_400_BAD_REQUEST)
            lot = get_object_or_404(Lot, pk=lot_id, tender=tender)
            winning_bid = get_object_or_404(
                Bid, pk=request.data.get('winning_bid'), tender=tender, lot=lot)
            award = Award.objects.filter(lot=lot).select_related('winning_bid').prefetch_related('milestones').first()
            if award and award_contract_started(award) and award.winning_bid_id != winning_bid.id:
                return Response({'detail': 'Winner cannot be changed after the contract has started.'}, status=status.HTTP_400_BAD_REQUEST)
            if not award:
                award = Award(lot=lot, tender=tender)
            tender_scope_bids = list(Bid.objects.select_related('supplier').filter(tender=tender, lot=lot))
            losing_bids = [bid for bid in tender_scope_bids if bid.id != winning_bid.id]
            change_summary = f'Awarded lot {lot.lot_number} to bid {winning_bid.bid_reference}'
            audit_metadata = {'winning_bid': winning_bid.bid_reference, 'lot_number': lot.lot_number}
        else:
            winning_bid = get_object_or_404(
                Bid, pk=request.data.get('winning_bid'), tender=tender)
            award = Award.objects.filter(tender=tender, lot=None).select_related('winning_bid').prefetch_related('milestones').first()
            if award and award_contract_started(award) and award.winning_bid_id != winning_bid.id:
                return Response({'detail': 'Winner cannot be changed after the contract has started.'}, status=status.HTTP_400_BAD_REQUEST)
            if not award:
                award = Award(tender=tender, lot=None)
            tender_scope_bids = list(Bid.objects.select_related('supplier').filter(tender=tender))
            losing_bids = [bid for bid in tender_scope_bids if bid.id != winning_bid.id]
            tender.status = TenderStatus.AWARDED
            change_summary = f'Awarded bid {winning_bid.bid_reference}'
            audit_metadata = {'winning_bid': winning_bid.bid_reference}

        contract_status = str(request.data.get('contract_status', award.contract_status if award.pk else ContractStatus.DRAFT)).strip().lower()
        if contract_status not in ContractStatus.values:
            return Response({'detail': 'Invalid contract status.'}, status=status.HTTP_400_BAD_REQUEST)
        if award.pk and award.contract_status == ContractStatus.COMPLETED:
            return Response(
                {'detail': 'Completed contracts are locked and cannot be changed.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if award.pk and award_contract_started(award) and contract_status == ContractStatus.DRAFT:
            return Response(
                {'detail': 'An active contract cannot be moved back to draft.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            contract_progress_percent = int(request.data.get('contract_progress_percent', award.contract_progress_percent if award.pk else 0))
        except (TypeError, ValueError):
            return Response({'detail': 'Contract progress must be numeric.'}, status=status.HTTP_400_BAD_REQUEST)
        if contract_progress_percent < 0 or contract_progress_percent > 100:
            return Response({'detail': 'Contract progress must be between 0 and 100.'}, status=status.HTTP_400_BAD_REQUEST)

        award.winning_bid = winning_bid
        award.selected_by = request.user
        award.decision_notes = str(request.data.get('decision_notes', '') or '').strip()
        award.contract_reference = str(request.data.get('contract_reference', award.contract_reference if award.pk else '') or '').strip()
        award.contract_status = contract_status
        award.contract_progress_percent = contract_progress_percent
        if lot is not None:
            award.lot = lot
        award.tender = tender
        award.save()

        winning_bid.status = BidStatus.AWARDED
        winning_bid.save(update_fields=['status'])
        if losing_bids:
            Bid.objects.filter(id__in=[bid.id for bid in losing_bids]).update(status=BidStatus.REJECTED)

        tender.save(update_fields=['status', 'updated_at'])
        maybe_finalize_tender_no_award(tender, actor=request.user)
        recalculate_award_contract_progress(award)
        create_tender_version(tender, user=request.user,
                              change_summary=change_summary)
        log_audit(request, 'awarded_tender', 'tender',
                  tender.id, audit_metadata)
        notify_award_result(tender, award, winning_bid, losing_bids)
        schedule_contract_milestone_reminders(award)
        return Response(AwardSerializer(award).data)


class ComplaintListCreateAPIView(APIView):
    def get(self, request):
        if not request.user.is_authenticated:
            return unauthorized_response()
        if get_user_role(request.user) == UserRole.SUPPLIER:
            complaints = Complaint.objects.select_related('tender').prefetch_related(
                'resolution_logs__updated_by'
            ).filter(
                supplier_email__iexact=request.user.email
            )
        else:
            denial = validate_committee_or_admin(request)
            if denial:
                return denial
            if not has_permission(request.user, 'manage_complaints', default=True):
                return forbidden_response()
            scoped_tenders = scope_tender_queryset(Tender.objects.all(), request.user)
            complaints = Complaint.objects.select_related('tender').prefetch_related(
                'resolution_logs__updated_by'
            ).filter(tender__in=scoped_tenders)
        log_audit(request, 'listed_complaints', 'complaint', 'all')
        return Response(ComplaintSerializer(complaints, many=True).data)

    def post(self, request):
        denial = validate_supplier(request)
        if denial:
            return denial
        tender = get_object_or_404(Tender, pk=request.data.get('tender'))
        if not supplier_can_view_tender_workflow(tender, request.user):
            return forbidden_response()

        payload = {
            'tender': tender.id,
            'supplier_name': request.data.get('supplier_name') or (request.user.get_full_name() or request.user.username),
            'supplier_email': request.data.get('supplier_email') or request.user.email,
            'summary': request.data.get('summary', ''),
            'details': request.data.get('details', ''),
            'status': request.data.get('status', 'open'),
        }
        serializer = ComplaintSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        complaint = serializer.save()
        log_audit(
            request,
            'created_complaint',
            'complaint',
            complaint.id,
            {'organization_id': complaint.tender.organization_id},
        )
        return Response(ComplaintSerializer(complaint).data, status=status.HTTP_201_CREATED)


class ComplaintStatusUpdateAPIView(APIView):
    def post(self, request, complaint_id):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        if not has_permission(request.user, 'manage_complaints', default=True):
            return forbidden_response()

        complaint = get_object_or_404(
            Complaint.objects.select_related('tender').prefetch_related(
                'resolution_logs__updated_by'
            ).filter(
                tender__in=scope_tender_queryset(Tender.objects.all(), request.user)
            ),
            pk=complaint_id,
        )
        new_status = request.data.get('status', ComplaintStatus.REVIEWING)
        if new_status not in ComplaintStatus.values:
            return Response({'detail': 'Invalid complaint status.'}, status=status.HTTP_400_BAD_REQUEST)

        old_status = complaint.status
        complaint.status = new_status
        complaint.save(update_fields=['status'])
        ComplaintResolutionLog.objects.create(
            complaint=complaint,
            updated_by=request.user,
            old_status=old_status,
            new_status=new_status,
            notes=request.data.get('notes', '').strip(),
        )
        complaint = Complaint.objects.select_related('tender').prefetch_related(
            'resolution_logs__updated_by'
        ).get(pk=complaint.pk)
        log_audit(request, 'updated_complaint_status', 'complaint',
                  complaint.id, {'from': old_status, 'to': new_status, 'organization_id': complaint.tender.organization_id})
        return Response(ComplaintSerializer(complaint).data)


class AuditLogListAPIView(APIView):
    def get(self, request):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        entries = AuditLog.objects.select_related('user').filter(user=request.user)
        organization = get_user_organization(request.user, create_missing=False)
        if organization:
            entries = entries.filter(
                Q(metadata__organization_id=organization.id)
                | Q(user__profile__organization=organization)
            )
        query = str(request.query_params.get('query', '')).strip()
        action = str(request.query_params.get('action', '')).strip()
        object_type = str(request.query_params.get('object_type', '')).strip()
        object_id = str(request.query_params.get('object_id', '')).strip()
        tender_id = str(request.query_params.get('tender_id', '')).strip()
        user_query = str(request.query_params.get('user', '')).strip()
        date_from = str(request.query_params.get('date_from', '')).strip()
        date_to = str(request.query_params.get('date_to', '')).strip()

        if query:
            entries = entries.filter(
                Q(action__icontains=query)
                | Q(object_type__icontains=query)
                | Q(object_id__icontains=query)
                | Q(user__username__icontains=query)
                | Q(user__email__icontains=query)
                | Q(user__first_name__icontains=query)
                | Q(user__last_name__icontains=query)
            )
        if action:
            entries = entries.filter(action=action)
        if object_type:
            entries = entries.filter(object_type=object_type)
        if object_id:
            entries = entries.filter(object_id=object_id)
        if tender_id:
            entries = entries.filter(
                Q(metadata__tender_id=str(tender_id))
                | Q(metadata__tender_id=int(tender_id) if tender_id.isdigit() else tender_id)
                | (Q(object_type='tender') & Q(object_id=tender_id))
            )
        if user_query:
            entries = entries.filter(
                Q(user__username__icontains=user_query)
                | Q(user__email__icontains=user_query)
                | Q(user__first_name__icontains=user_query)
                | Q(user__last_name__icontains=user_query)
            )

        def parse_filter_datetime(value):
            if not value:
                return None
            parsed = parse_datetime(value)
            if not parsed:
                return None
            if timezone.is_naive(parsed):
                return timezone.make_aware(parsed, timezone.get_current_timezone())
            return parsed

        start_at = parse_filter_datetime(date_from)
        end_at = parse_filter_datetime(date_to)
        if start_at:
            entries = entries.filter(created_at__gte=start_at)
        if end_at:
            entries = entries.filter(created_at__lte=end_at)

        try:
            page = max(int(request.query_params.get('page', 1)), 1)
        except (TypeError, ValueError):
            page = 1
        try:
            page_size = int(request.query_params.get('page_size', 20))
        except (TypeError, ValueError):
            page_size = 20
        page_size = min(max(page_size, 5), 100)

        paginator = Paginator(entries, page_size)
        try:
            page_obj = paginator.page(page)
        except EmptyPage:
            page_obj = paginator.page(paginator.num_pages or 1)

        payload = {
            'count': paginator.count,
            'page': page_obj.number,
            'page_size': page_size,
            'total_pages': paginator.num_pages,
            'available_actions': list(
                entries.order_by('action').values_list('action', flat=True).distinct()
            ),
            'available_object_types': list(
                entries.order_by('object_type').values_list('object_type', flat=True).distinct()
            ),
            'results': AuditLogSerializer(page_obj.object_list, many=True).data,
        }
        log_audit(request, 'viewed_audit_logs', 'audit_log', 'all', {
            'page': page_obj.number,
            'page_size': page_size,
            'query': query,
            'action': action,
            'object_type': object_type,
            'object_id': object_id,
            'tender_id': tender_id,
        })
        return Response(payload)


class NotificationEventListAPIView(APIView):
    def _visible_notifications(self, request):
        recipients = [value for value in {
            request.user.email,
            request.user.username,
            getattr(getattr(request.user, 'profile', None), 'phone', ''),
        } if value]
        organization = get_user_organization(request.user, create_missing=False)
        filters = Q(recipient__in=recipients)
        if organization:
            filters |= (
                Q(payload__organization_id=organization.id)
                & Q(recipient__in=['', 'organization'])
            )
        return NotificationEvent.objects.filter(
            filters,
            channel=NotificationChannel.DASHBOARD,
        )

    def get(self, request):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        events = self._visible_notifications(request).order_by('-created_at')[:500]
        log_audit(request, 'viewed_notification_events', 'notification', 'all')
        return Response(NotificationEventSerializer(events, many=True).data)

    def post(self, request):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        raw_ids = request.data.get('ids', request.data.get('id'))
        if raw_ids is None:
            return Response({'detail': 'A notification id is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(raw_ids, list):
            raw_ids = [raw_ids]
        notification_ids = []
        for raw_id in raw_ids:
            try:
                notification_ids.append(int(raw_id))
            except (TypeError, ValueError):
                continue
        if not notification_ids:
            return Response({'detail': 'A valid notification id is required.'}, status=status.HTTP_400_BAD_REQUEST)

        events = self._visible_notifications(request).filter(id__in=notification_ids, is_read=False)
        updated = events.update(is_read=True, read_at=timezone.now())
        unread_count = self._visible_notifications(request).filter(is_read=False).count()
        log_audit(request, 'marked_notification_read', 'notification', ','.join(str(value) for value in notification_ids))
        return Response({'updated': updated, 'unread_count': unread_count})


class SupplierPerformanceAPIView(APIView):
    def get(self, request):
        denial = validate_admin(request)
        if denial:
            return denial
        log_audit(request, 'viewed_supplier_performance',
                  'supplier', 'analytics')
        return Response(build_supplier_performance())


class BidAIInsightListCreateAPIView(APIView):
    def get(self, request, tender_id):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        tender = get_object_or_404(Tender, pk=tender_id)
        if not tender_is_accessible_by_user(tender, request.user):
            return forbidden_response()
        insights = BidAIInsight.objects.filter(tender_id=tender_id)
        log_audit(request, 'listed_ai_insights', 'tender', tender_id)
        return Response(BidAIInsightSerializer(insights, many=True).data)

    def post(self, request, tender_id):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial
        tender = get_object_or_404(Tender, pk=tender_id)
        if not tender_is_accessible_by_user(tender, request.user):
            return forbidden_response()
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        payload = {
            'tender': tender_id,
            'bid': request.data.get('bid'),
            'insight_type': request.data.get('insight_type'),
            'severity': request.data.get('severity', 'medium'),
            'message': request.data.get('message', '').strip(),
            'evidence': request.data.get('evidence', {}),
        }
        serializer = BidAIInsightSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        insight = serializer.save()
        log_audit(request, 'created_ai_insight', 'ai_insight', insight.id)
        return Response(BidAIInsightSerializer(insight).data, status=status.HTTP_201_CREATED)


class BidAIInsightGenerateAPIView(APIView):
    def post(self, request, tender_id):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        tender = get_object_or_404(scope_tender_queryset(
            Tender.objects.all(), request.user), pk=tender_id)
        ownership_denial = creator_only_admin_action_denial(request, tender)
        if ownership_denial:
            return ownership_denial
        replace_previous = str(request.data.get(
            'replace_previous', 'false')).lower() == 'true'
        insights = generate_ai_insights_for_tender(
            tender, replace_previous=replace_previous)
        log_audit(
            request,
            'generated_ai_insights',
            'tender',
            tender.id,
            {'created_count': len(insights),
             'replace_previous': replace_previous},
        )
        return Response(BidAIInsightSerializer(insights, many=True).data, status=status.HTTP_201_CREATED)


class ContractMilestoneListCreateAPIView(APIView):
    def get(self, request, tender_id):
        denial = validate_committee_or_admin(request)
        if denial:
            return denial

        award = resolve_award_for_tender(tender_id, request.query_params.get('lot_id'))
        if not award:
            return Response([])
        if not tender_is_accessible_by_user(award.tender, request.user):
            return forbidden_response()

        log_audit(request, 'listed_contract_milestones', 'award', award.id)
        return Response(ContractMilestoneSerializer(award.milestones.all(), many=True).data)

    def post(self, request, tender_id):
        denial = validate_admin(request)
        if denial:
            return denial

        award = resolve_award_for_tender(tender_id, request.data.get('lot'))
        if not award:
            return Response({'detail': 'Create an award before adding milestones.'}, status=status.HTTP_400_BAD_REQUEST)
        if not tender_is_accessible_by_user(award.tender, request.user):
            return forbidden_response()
        if award.contract_status == ContractStatus.COMPLETED:
            return Response({'detail': 'Completed contracts are locked and cannot be changed.'}, status=status.HTTP_400_BAD_REQUEST)
        ownership_denial = creator_only_admin_action_denial(request, award.tender)
        if ownership_denial:
            return ownership_denial
        payload = {
            'award': award.id,
            'title': request.data.get('title', '').strip(),
            'due_date': request.data.get('due_date'),
            'is_completed': bool(request.data.get('is_completed', False)),
            'notes': request.data.get('notes', '').strip(),
        }
        serializer = ContractMilestoneSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        milestone = serializer.save()
        recalculate_award_contract_progress(award)
        schedule_contract_milestone_reminders(award)
        log_audit(request, 'created_contract_milestone', 'award',
                  award.id, {'milestone_id': milestone.id})
        return Response(ContractMilestoneSerializer(milestone).data, status=status.HTTP_201_CREATED)


class ContractMilestoneDetailAPIView(APIView):
    def patch(self, request, tender_id, milestone_id):
        denial = validate_admin(request)
        if denial:
            return denial

        award = resolve_award_for_tender(tender_id, request.data.get('lot'))
        if not award:
            return Response({'detail': 'Create an award before updating milestones.'}, status=status.HTTP_400_BAD_REQUEST)
        if not tender_is_accessible_by_user(award.tender, request.user):
            return forbidden_response()
        if award.contract_status == ContractStatus.COMPLETED:
            return Response({'detail': 'Completed contracts are locked and cannot be changed.'}, status=status.HTTP_400_BAD_REQUEST)
        ownership_denial = creator_only_admin_action_denial(request, award.tender)
        if ownership_denial:
            return ownership_denial

        milestone = get_object_or_404(award.milestones, pk=milestone_id)
        payload = {
            'award': award.id,
            'title': request.data.get('title', milestone.title).strip(),
            'due_date': request.data.get('due_date', milestone.due_date),
            'is_completed': bool(request.data.get('is_completed', milestone.is_completed)),
            'notes': request.data.get('notes', milestone.notes).strip(),
        }
        serializer = ContractMilestoneSerializer(milestone, data=payload, partial=True)
        serializer.is_valid(raise_exception=True)
        milestone = serializer.save()
        recalculate_award_contract_progress(award)
        schedule_contract_milestone_reminders(award)
        log_audit(request, 'updated_contract_milestone', 'award',
                  award.id, {'milestone_id': milestone.id})
        return Response(ContractMilestoneSerializer(milestone).data)

    def delete(self, request, tender_id, milestone_id):
        denial = validate_admin(request)
        if denial:
            return denial

        award = resolve_award_for_tender(tender_id, request.data.get('lot'))
        if not award:
            return Response({'detail': 'Create an award before deleting milestones.'}, status=status.HTTP_400_BAD_REQUEST)
        if not tender_is_accessible_by_user(award.tender, request.user):
            return forbidden_response()
        if award.contract_status == ContractStatus.COMPLETED:
            return Response({'detail': 'Completed contracts are locked and cannot be changed.'}, status=status.HTTP_400_BAD_REQUEST)
        ownership_denial = creator_only_admin_action_denial(request, award.tender)
        if ownership_denial:
            return ownership_denial

        milestone = get_object_or_404(award.milestones, pk=milestone_id)
        milestone.delete()
        recalculate_award_contract_progress(award)
        log_audit(request, 'deleted_contract_milestone', 'award',
                  award.id, {'milestone_id': milestone_id})
        return Response(status=status.HTTP_204_NO_CONTENT)


class SeedDemoAPIView(APIView):
    def post(self, request):
        denial = validate_roles(
            request, [UserRole.SUPER_ADMIN, UserRole.ADMIN])
        if denial:
            return denial
        created = seed_demo_data()
        log_audit(request, 'seeded_demo_data', 'system',
                  'seed_demo', {'created': created})
        return Response({'seeded': created})


class ClarificationViewSet(viewsets.ModelViewSet):
    """
    API endpoint for handling tender clarifications.
    Suppliers can ask questions, and buyers can answer them.
    """
    queryset = Clarification.objects.all()
    serializer_class = ClarificationSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """
        - Suppliers can see public clarifications and their own.
        - Buyers/Admins can see all clarifications for tenders they manage.
        """
        user = self.request.user
        tender_id = self.request.query_params.get('tender_id')
        if get_user_role(user) == UserRole.SUPPLIER:
            queryset = Clarification.objects.filter(
                Q(is_public=True) | Q(user=user)
            ).distinct()
        else:
            queryset = Clarification.objects.filter(
                tender__in=scope_tender_queryset(Tender.objects.all(), user)
            )

        if tender_id:
            queryset = queryset.filter(tender_id=tender_id)
        return queryset

    def perform_create(self, serializer):
        tender = get_object_or_404(Tender, pk=self.request.data.get('tender'))
        role = get_user_role(self.request.user)
        if role == UserRole.SUPPLIER:
            if tender.status not in {TenderStatus.ACTIVE, TenderStatus.EVALUATION, TenderStatus.CLOSED}:
                raise DRFValidationError('Clarifications are not open for this tender.')
        elif not tender_is_accessible_by_user(tender, self.request.user):
            raise DRFValidationError('You do not have access to this tender.')
        serializer.save(user=self.request.user, tender=tender)

    @action(detail=True, methods=['post'], permission_classes=[permissions.IsAuthenticated])
    def answer(self, request, pk=None):
        clarification = self.get_object()
        if not tender_is_accessible_by_user(clarification.tender, request.user):
            return forbidden_response()
        if not tender_user_can_answer_clarifications(clarification.tender, request.user):
            return Response(
                {'detail': 'You do not have permission to answer clarifications for this tender.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        answer = request.data.get('answer')
        if not answer:
            return Response({'error': 'Answer cannot be empty.'}, status=status.HTTP_400_BAD_REQUEST)

        clarification.answer = answer
        clarification.answered_at = timezone.now()
        clarification.save()
        return Response(ClarificationSerializer(clarification).data)
