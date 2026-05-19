import json
import os
import random
import shutil
import subprocess
import tempfile
from datetime import timedelta

from django.contrib.auth.models import User
from django.contrib.auth.hashers import check_password, make_password
from django.db import models
from django.db.models import Avg, Count
from django.db.models.functions import TruncMonth
from django.utils import timezone

from .models import (
    AuditLog,
    AIInsightSeverity,
    AIInsightType,
    ApplicantType,
    Bid,
    BidAIInsight,
    BidCriterionScore,
    BidDocument,
    BidDocumentType,
    BidEvaluation,
    CommitteeMember,
    CommitteeDecisionStatus,
    CommitteePermissionRole,
    Complaint,
    ContractStatus,
    EvaluationRecommendation,
    EvaluationCriteria,
    Lot,
    LotStatus,
    OpeningPermissionStatus,
    Organization,
    SupplierKind,
    Tender,
    TenderScopeType,
    TenderDocument,
    TenderDocumentRequirement,
    TenderStatus,
    TenderVersion,
    TwoFactorChallenge,
    UserProfile,
    UserRole,
    VirusScanStatus,
    default_role_permissions,
)
from .notifications import send_notification_email


PRIVILEGED_ROLES = {
    UserRole.SUPER_ADMIN,
    UserRole.SOURCE_LEADER,
    UserRole.PROCUREMENT_OFFICER,
    UserRole.COMMITTEE_MEMBER,
    UserRole.ADMIN,
}


def parse_json_list(raw_value):
    if not raw_value:
        return []
    if isinstance(raw_value, list):
        return raw_value
    return json.loads(raw_value)


def ensure_profile(user, role=UserRole.SUPPLIER, company_name='', phone='', supplier_kind=None):
    resolved_supplier_kind = supplier_kind if supplier_kind is not None else SupplierKind.COMPANY
    profile, created = UserProfile.objects.get_or_create(
        user=user,
        defaults={
            'role': role,
            'supplier_kind': resolved_supplier_kind,
            'application_levels': ['country'] if role == UserRole.SUPPLIER else [],
            'company_name': company_name,
            'phone': phone,
            'is_approved': True,
            'country_scopes': [],
            'state_scopes': [],
            'city_scopes': [],
            'must_change_password': False,
        },
    )
    if not created:
        changed = False
        if role and profile.role != role and not user.is_staff and not user.is_superuser:
            profile.role = role
            changed = True
        if company_name and profile.company_name != company_name:
            profile.company_name = company_name
            changed = True
        if supplier_kind is not None and profile.supplier_kind != supplier_kind and role == UserRole.SUPPLIER:
            profile.supplier_kind = supplier_kind
            changed = True
        if phone and profile.phone != phone:
            profile.phone = phone
            changed = True
        if profile.country_scopes is None:
            profile.country_scopes = []
            changed = True
        if profile.state_scopes is None:
            profile.state_scopes = []
            changed = True
        if profile.city_scopes is None:
            profile.city_scopes = []
            changed = True
        if profile.application_levels is None:
            profile.application_levels = ['country'] if role == UserRole.SUPPLIER else []
            changed = True
        if changed:
            profile.save()
    return profile


def build_default_organization_name(user):
    base_name = user.get_full_name() or user.email or user.username or 'Organization'
    base_name = base_name.strip()[:200]
    candidate = f'{base_name} Tender Organization'
    if not Organization.objects.filter(name=candidate).exists():
        return candidate

    suffix = 2
    while True:
        named_candidate = f'{candidate} {suffix}'
        if not Organization.objects.filter(name=named_candidate).exists():
            return named_candidate
        suffix += 1


def get_user_organization(user, create_missing=False):
    if not user or not user.is_authenticated:
        return None

    profile = ensure_profile(user, role=get_user_role(user))
    if profile.organization:
        return profile.organization

    if not create_missing or get_user_role(user) == UserRole.SUPPLIER:
        return None

    organization = Organization.objects.create(
        owner=user,
        name=build_default_organization_name(user),
        contact_email=user.email,
    )
    profile.organization = organization
    if not profile.country_scopes:
        profile.country_scopes = normalize_country_scopes(
            [organization.country_code], fallback=None)
    profile.save(update_fields=['organization', 'country_scopes'])
    return organization


def get_role_permissions(user):
    role = get_user_role(user)
    organization = get_user_organization(user, create_missing=False)
    permissions = dict(get_role_permission_matrix(organization).get(role, {}))
    profile = getattr(user, 'profile', None)
    user_permissions = getattr(profile, 'user_permissions', {}) if profile else {}
    if isinstance(user_permissions, dict):
        permissions.update(user_permissions)
    return permissions


ROLE_PERMISSION_LABELS = {
    'manage_tenders': 'Manage Tenders',
    'edit_tenders': 'Edit Tenders',
    'publish_tenders': 'Publish Tenders',
    'republish_tenders': 'Republish Tenders',
    'approve_tenders': 'Approve Tenders',
    'evaluate_bids': 'Evaluate Bids',
    'extend_tenders': 'Extend Tenders',
    'manage_clarifications': 'Manage Clarifications',
    'manage_complaints': 'Manage Complaints',
    'view_audit_logs': 'View Audit Logs',
    'manage_organization': 'Manage Organization',
    'award_tenders': 'Award Tenders',
    'manage_contracts': 'Manage Contracts',
    'manage_milestones': 'Manage Milestones',
}

COMMITTEE_ROLE_PERMISSION_LABELS = {
    'respond_assignment': 'Accept / Reject Assignment',
    'complete_review': 'Complete Review',
    'grant_opening_permission': 'Grant Opening Permission',
    'open_bids': 'Open Bids For Evaluation',
    'award_tenders': 'Award Tenders',
    'manage_contracts': 'Manage Contracts',
    'manage_milestones': 'Manage Milestones',
    'answer_clarifications': 'Answer Clarifications',
    'manage_complaints': 'Manage Complaints',
}


def get_role_permission_catalog():
    defaults = default_role_permissions()
    staff_permissions = []
    staff_permission_keys = []
    for permissions in defaults.values():
        for key in permissions.keys():
            if key not in staff_permission_keys and key in ROLE_PERMISSION_LABELS:
                staff_permission_keys.append(key)
    for key in staff_permission_keys:
        staff_permissions.append({'key': key, 'label': ROLE_PERMISSION_LABELS[key]})

    committee_permissions = []
    committee_permission_keys = []
    committee_defaults = {
        CommitteePermissionRole.CHAIR: {
            'respond_assignment': True,
            'complete_review': True,
            'grant_opening_permission': True,
            'open_bids': True,
            'award_tenders': True,
            'manage_contracts': True,
            'manage_milestones': True,
            'answer_clarifications': True,
            'manage_complaints': True,
        },
        CommitteePermissionRole.REVIEWER: {
            'respond_assignment': True,
            'complete_review': True,
            'grant_opening_permission': False,
            'open_bids': False,
            'award_tenders': False,
            'manage_contracts': False,
            'manage_milestones': False,
            'answer_clarifications': True,
            'manage_complaints': True,
        },
        CommitteePermissionRole.EVALUATOR: {
            'respond_assignment': True,
            'complete_review': True,
            'grant_opening_permission': True,
            'open_bids': True,
            'award_tenders': True,
            'manage_contracts': True,
            'manage_milestones': True,
            'answer_clarifications': True,
            'manage_complaints': True,
        },
        CommitteePermissionRole.OBSERVER: {
            'respond_assignment': True,
            'complete_review': False,
            'grant_opening_permission': False,
            'open_bids': False,
            'award_tenders': False,
            'manage_contracts': False,
            'manage_milestones': False,
            'answer_clarifications': False,
            'manage_complaints': False,
        },
    }
    for permissions in committee_defaults.values():
        for key in permissions.keys():
            if key not in committee_permission_keys and key in COMMITTEE_ROLE_PERMISSION_LABELS:
                committee_permission_keys.append(key)
    for key in committee_permission_keys:
        committee_permissions.append({'key': key, 'label': COMMITTEE_ROLE_PERMISSION_LABELS[key]})

    return {
        'staff_roles': [
            UserRole.SUPER_ADMIN,
            UserRole.ADMIN,
            UserRole.SOURCE_LEADER,
            UserRole.PROCUREMENT_OFFICER,
            UserRole.COMMITTEE_MEMBER,
        ],
        'staff_permissions': staff_permissions,
        'committee_roles': [
            CommitteePermissionRole.CHAIR,
            CommitteePermissionRole.REVIEWER,
            CommitteePermissionRole.EVALUATOR,
            CommitteePermissionRole.OBSERVER,
        ],
        'committee_permissions': committee_permissions,
    }


def get_role_permission_matrix(organization=None):
    merged = {}
    defaults = default_role_permissions()
    overrides = getattr(organization, 'role_permissions', None) or {}
    for role_key, permissions in defaults.items():
        merged[role_key] = dict(permissions)
    for role_key, permissions in overrides.items():
        if isinstance(permissions, dict):
            merged[role_key] = {
                **merged.get(role_key, {}),
                **permissions,
            }
    return merged


def has_permission(user, permission_key, default=False):
    role = get_user_role(user)
    if role == UserRole.SUPER_ADMIN:
        return True
    permissions = get_role_permissions(user)
    if permission_key in permissions:
        return bool(permissions[permission_key])
    return default


def normalize_country_scopes(scopes, fallback='SO'):
    normalized = []
    for scope in scopes or []:
        value = str(scope).strip().upper()
        if value and value not in normalized:
            normalized.append(value)
    if not normalized and fallback:
        normalized.append(str(fallback).strip().upper())
    return normalized


def normalize_text_scope_values(scopes):
    normalized = []
    seen = set()
    for scope in scopes or []:
        value = str(scope).strip()
        key = value.lower()
        if value and key not in seen:
            normalized.append(value)
            seen.add(key)
    return normalized


def normalize_scope_levels(levels, fallback=None):
    allowed = {'international', 'country', 'state', 'city'}
    normalized = []
    for level in levels or []:
        value = str(level).strip().lower()
        if value in allowed and value not in normalized:
            normalized.append(value)
    if not normalized and fallback:
        fallback_value = str(fallback).strip().lower()
        if fallback_value in allowed:
            normalized.append(fallback_value)
    return normalized


EICAR_SIGNATURE = b'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'


def _read_uploaded_file(file_obj):
    position = None
    if hasattr(file_obj, 'tell'):
        try:
            position = file_obj.tell()
        except (OSError, ValueError):
            position = None
    if hasattr(file_obj, 'seek'):
        file_obj.seek(0)
    try:
        if hasattr(file_obj, 'chunks'):
            return b''.join(file_obj.chunks())
        return file_obj.read()
    finally:
        if hasattr(file_obj, 'seek'):
            file_obj.seek(position or 0)


def _scan_with_clamav(file_obj):
    scanner = shutil.which('clamscan')
    if not scanner:
        return None

    temporary_path = ''
    try:
        if hasattr(file_obj, 'temporary_file_path'):
            temporary_path = file_obj.temporary_file_path()
            remove_after_scan = False
        else:
            suffix = os.path.splitext(getattr(file_obj, 'name', '') or '')[1]
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temporary_file:
                temporary_file.write(_read_uploaded_file(file_obj))
                temporary_path = temporary_file.name
            remove_after_scan = True

        result = subprocess.run(
            [scanner, '--no-summary', temporary_path],
            capture_output=True,
            text=True,
            timeout=45,
            check=False,
        )
        if result.returncode == 0:
            return VirusScanStatus.CLEAN
        if result.returncode == 1:
            return VirusScanStatus.FLAGGED
    except (OSError, subprocess.SubprocessError):
        return None
    finally:
        if temporary_path and locals().get('remove_after_scan'):
            try:
                os.remove(temporary_path)
            except OSError:
                pass

    return None


def scan_uploaded_file(file_obj):
    if not file_obj:
        return VirusScanStatus.PENDING

    clamav_status = _scan_with_clamav(file_obj)
    if clamav_status:
        return clamav_status

    content = _read_uploaded_file(file_obj)
    if EICAR_SIGNATURE in content:
        return VirusScanStatus.FLAGGED
    return VirusScanStatus.CLEAN


def award_contract_started(award):
    return getattr(award, 'contract_status', ContractStatus.DRAFT) != ContractStatus.DRAFT


def recalculate_award_contract_progress(award, *, save=True):
    milestones = award.milestones.all()
    total = milestones.count()
    completed = milestones.filter(is_completed=True).count()
    update_fields = set()

    if total:
        progress = int(round((completed / total) * 100))
        if award.contract_progress_percent != progress:
            award.contract_progress_percent = progress
            update_fields.add('contract_progress_percent')
        if completed == total and award.contract_status != ContractStatus.COMPLETED:
            award.contract_status = ContractStatus.COMPLETED
            update_fields.add('contract_status')
        elif completed and award.contract_status == ContractStatus.ACTIVE:
            award.contract_status = ContractStatus.IN_PROGRESS
            update_fields.add('contract_status')
    elif award.contract_status == ContractStatus.COMPLETED and award.contract_progress_percent != 100:
        award.contract_progress_percent = 100
        update_fields.add('contract_progress_percent')

    if save and update_fields:
        award.save(update_fields=sorted(update_fields))
    return award.contract_progress_percent


def generate_tender_reference(country_code='SO', created_at=None):
    created_at = created_at or timezone.now()
    country = (country_code or 'SO').strip().upper()
    month = f'{created_at.month:02d}'
    month_start = created_at.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if created_at.month == 12:
        next_month = created_at.replace(year=created_at.year + 1, month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
    else:
        next_month = created_at.replace(month=created_at.month + 1, day=1, hour=0, minute=0, second=0, microsecond=0)
    counter = Tender.objects.filter(created_at__gte=month_start, created_at__lt=next_month).count() + 1
    return f'SCI/ITB/{country}/CO/{month}/{counter:03d}'


def active_committee_members_queryset(tender):
    delegated_parent_ids = CommitteeMember.objects.filter(
        tender=tender,
        delegated_from__isnull=False,
    ).values_list('delegated_from_id', flat=True)
    return tender.committee_members.exclude(id__in=delegated_parent_ids)


def get_committee_member_for_user(tender, user):
    if not user or not getattr(user, 'is_authenticated', False):
        return None
    return tender.committee_members.filter(
        models.Q(user=user) | models.Q(email__iexact=user.email)
    ).order_by('-id').first()


def committee_member_has_permission(tender, member, permission_key, default=False):
    if not member:
        return False
    role = member.role or CommitteePermissionRole.REVIEWER
    permissions = get_role_permission_matrix(getattr(tender, 'organization', None)).get(role, {})
    if permission_key in permissions:
        return bool(permissions[permission_key])
    return default


def tender_user_can_answer_clarifications(tender, user):
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    if tender.created_by_id == user.id:
        return True
    role = get_user_role(user)
    if role in {UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER}:
        organization = get_user_organization(user, create_missing=False)
        return bool(
            organization
            and organization.id == tender.organization_id
            and has_permission(user, 'manage_clarifications', default=True)
        )
    member = get_committee_member_for_user(tender, user)
    return committee_member_has_permission(tender, member, 'answer_clarifications')


def tender_user_can_complete_review(tender, user):
    member = get_committee_member_for_user(tender, user)
    return committee_member_has_permission(tender, member, 'complete_review')


def tender_user_can_grant_opening_permission(tender, user):
    member = get_committee_member_for_user(tender, user)
    return committee_member_has_permission(tender, member, 'grant_opening_permission')


def tender_user_can_open_bids(tender, user):
    role = get_user_role(user)
    if role in {UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SOURCE_LEADER, UserRole.PROCUREMENT_OFFICER}:
        organization = get_user_organization(user, create_missing=False)
        return bool(
            organization
            and organization.id == tender.organization_id
            and has_permission(user, 'evaluate_bids', default=True)
        )
    member = get_committee_member_for_user(tender, user)
    return committee_member_has_permission(tender, member, 'open_bids')


def all_committee_reviews_completed(tender):
    members = [
        member
        for member in active_committee_members_queryset(tender)
        if committee_member_has_permission(tender, member, 'complete_review')
    ]
    return bool(members) and all(
        member.decision_status == CommitteeDecisionStatus.COMPLETED
        for member in members
    )


def all_open_permissions_granted(tender):
    members = [
        member
        for member in active_committee_members_queryset(tender)
        if committee_member_has_permission(tender, member, 'grant_opening_permission')
    ]
    return not members or all(
        member.opening_permission_status == OpeningPermissionStatus.GRANTED
        for member in members
    )


def next_bid_for_evaluation(tender, lot=None):
    bids = tender.bids
    if lot is not None:
        bids = bids.filter(lot=lot)
    opened_pending = bids.filter(
        is_open_for_evaluation=True,
        evaluation__isnull=True,
    ).order_by('submitted_at', 'id').first()
    if opened_pending:
        return opened_pending
    return bids.filter(evaluation__isnull=True).order_by('submitted_at', 'id').first()


def supplier_has_applied_to_tender(tender, user):
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    return tender.bids.filter(supplier=user).exists()


def supplier_has_applied_to_lot(tender, user, lot):
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    return tender.bids.filter(supplier=user, lot=lot).exists()


def supplier_can_apply_to_tender(tender, user):
    if not user or not getattr(user, 'is_authenticated', False):
        return False, 'Authentication required.'
    if get_user_role(user) != UserRole.SUPPLIER:
        return False, 'Only suppliers can apply to tenders.'
    if supplier_has_applied_to_tender(tender, user) and not tender.lots_enabled:
        return False, 'You have already applied to this tender.'

    profile = getattr(user, 'profile', None)
    supplier_kind = getattr(profile, 'supplier_kind', SupplierKind.COMPANY)
    if tender.applicant_type == ApplicantType.INDIVIDUAL and supplier_kind != SupplierKind.INDIVIDUAL:
        return False, 'This tender accepts individual suppliers only.'
    if tender.applicant_type == ApplicantType.COMPANY and supplier_kind != SupplierKind.COMPANY:
        return False, 'This tender accepts company suppliers only.'

    if tender.lots_enabled:
        open_lots = list(tender.lots.filter(status=LotStatus.OPEN))
        if not open_lots:
            return False, 'No open lots are available for this tender.'
        applied_lot_ids = set(
            tender.bids.filter(supplier=user, lot__isnull=False).values_list('lot_id', flat=True)
        )
        if open_lots and all(lot.id in applied_lot_ids for lot in open_lots):
            return False, 'You have already applied to every open lot for this tender.'

    application_levels = normalize_scope_levels(
        getattr(tender, 'application_levels', []),
        fallback='international' if (getattr(tender, 'is_international', False) or tender.scope_type == TenderScopeType.INTERNATIONAL) else tender.scope_type,
    )
    supplier_levels = set(get_user_application_levels(user))
    if not supplier_levels:
        return False, 'Your supplier apply-from settings are incomplete.'

    matched_levels = supplier_levels & set(application_levels)
    if not matched_levels:
        return False, 'Your supplier apply-from settings do not match this tender.'

    if 'international' in matched_levels:
        return True, ''

    country_scopes = set(normalize_country_scopes(getattr(profile, 'country_scopes', []), fallback=None)) if profile else set()
    country_matches = not country_scopes or tender.country_code.upper() in country_scopes
    if not country_matches:
        return False, 'Your supplier country scope does not match this tender.'

    if 'country' in matched_levels:
        return True, ''

    state_scopes = {state.lower() for state in get_user_state_scopes(user)}
    city_scopes = {city.lower() for city in get_user_city_scopes(user)}
    if 'state' in matched_levels and tender.scope_states:
        tender_states = {state.lower() for state in normalize_text_scope_values(tender.scope_states)}
        if state_scopes and tender_states and state_scopes & tender_states:
            return True, ''
    if 'city' in matched_levels and tender.scope_cities:
        tender_cities = {city.lower() for city in normalize_text_scope_values(tender.scope_cities)}
        if city_scopes and tender_cities and city_scopes & tender_cities:
            return True, ''

    return False, 'Your supplier apply-from settings do not match this tender.'


def get_user_country_scopes(user):
    if not user or not user.is_authenticated:
        return []
    profile = getattr(user, 'profile', None)
    if profile and profile.country_scopes:
        return normalize_country_scopes(profile.country_scopes, fallback=None)
    if profile and profile.organization and profile.organization.country_code:
        return [profile.organization.country_code.upper()]
    return ['SO']


def get_user_state_scopes(user):
    if not user or not user.is_authenticated:
        return []
    profile = getattr(user, 'profile', None)
    return normalize_text_scope_values(getattr(profile, 'state_scopes', []))


def get_user_city_scopes(user):
    if not user or not user.is_authenticated:
        return []
    profile = getattr(user, 'profile', None)
    return normalize_text_scope_values(getattr(profile, 'city_scopes', []))


def get_user_application_levels(user):
    if not user or not user.is_authenticated:
        return []
    profile = getattr(user, 'profile', None)
    if not profile:
        return []
    levels = normalize_scope_levels(getattr(profile, 'application_levels', []), fallback=None)
    if levels:
        return levels
    inferred = []
    if getattr(profile, 'country_scopes', []):
        inferred.append('country')
    if getattr(profile, 'state_scopes', []):
        inferred.append('state')
    if getattr(profile, 'city_scopes', []):
        inferred.append('city')
    return inferred or ['country']


def supplier_can_view_tender_workflow(tender, user):
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    if get_user_role(user) != UserRole.SUPPLIER:
        return tender_is_accessible_by_user(tender, user)
    if tender.bids.filter(supplier=user).exists():
        return True
    return tender_is_accessible_by_user(tender, user)


def tender_is_accessible_by_user(tender, user):
    if not user or not user.is_authenticated:
        return False
    role = get_user_role(user)
    organization = get_user_organization(user, create_missing=False)
    if organization and role != UserRole.SUPPLIER and tender.organization_id != organization.id:
        return False
    if role == UserRole.COMMITTEE_MEMBER:
        is_assigned = tender.committee_members.filter(
            models.Q(user=user) | models.Q(email__iexact=user.email)
        ).exists()
        if tender.status == TenderStatus.DRAFT:
            return tender.created_by_id == user.id
        if not (is_assigned or tender.created_by_id == user.id):
            return False
    if role != UserRole.SUPPLIER:
        user_states = {state.lower() for state in get_user_state_scopes(user)}
        if user_states and tender.created_by_id != user.id:
            tender_states = {
                state.lower()
                for state in normalize_text_scope_values(
                    list(getattr(tender, 'scope_states', []) or [])
                    + list(getattr(tender, 'location_states', []) or [])
                )
            }
            if not tender_states or not (user_states & tender_states):
                return False
    if role == UserRole.SUPPLIER:
        if supplier_has_applied_to_tender(tender, user):
            return True
        profile = getattr(user, 'profile', None)
        supplier_kind = getattr(profile, 'supplier_kind', SupplierKind.COMPANY)
        if tender.applicant_type == ApplicantType.INDIVIDUAL and supplier_kind != SupplierKind.INDIVIDUAL:
            return False
        if tender.applicant_type == ApplicantType.COMPANY and supplier_kind != SupplierKind.COMPANY:
            return False
    application_levels = normalize_scope_levels(
        getattr(tender, 'application_levels', []),
        fallback='international' if (getattr(tender, 'is_international', False) or tender.scope_type == TenderScopeType.INTERNATIONAL) else tender.scope_type,
    )
    if role == UserRole.SUPPLIER:
        supplier_levels = set(get_user_application_levels(user))
        if not supplier_levels:
            return False
        matched_levels = supplier_levels & set(application_levels)
        if not matched_levels:
            return False
        profile = getattr(user, 'profile', None)
        country_scopes = set(normalize_country_scopes(getattr(profile, 'country_scopes', []), fallback=None)) if profile else set()
        state_scopes = {state.lower() for state in get_user_state_scopes(user)}
        city_scopes = {city.lower() for city in get_user_city_scopes(user)}
        country_matches = not country_scopes or tender.country_code.upper() in country_scopes
        if 'international' in matched_levels:
            return True
        if not country_matches:
            return False
        if 'country' in matched_levels:
            return True
        if 'state' in matched_levels and tender.scope_states:
            tender_states = {state.lower() for state in normalize_text_scope_values(tender.scope_states)}
            if state_scopes and tender_states and state_scopes & tender_states:
                return True
        if 'city' in matched_levels and tender.scope_cities:
            tender_cities = {city.lower() for city in normalize_text_scope_values(tender.scope_cities)}
            if city_scopes and tender_cities and city_scopes & tender_cities:
                return True
        return False
    if 'international' in application_levels:
        return True
    user_scopes = set(get_user_country_scopes(user))
    if not user_scopes:
        return True
    if tender.country_code.upper() not in user_scopes:
        return False
    if 'state' in application_levels and tender.scope_states:
        user_states = {state.lower() for state in get_user_state_scopes(user)}
        tender_states = {state.lower() for state in normalize_text_scope_values(tender.scope_states)}
        if user_states and tender_states:
            return bool(user_states & tender_states)
    return True


def scope_tender_queryset(queryset, user):
    if not user or not user.is_authenticated:
        return queryset
    role = get_user_role(user)
    organization = get_user_organization(user, create_missing=False)
    if organization and role != UserRole.SUPPLIER:
        queryset = queryset.filter(organization=organization)
    if role == UserRole.COMMITTEE_MEMBER:
        queryset = queryset.filter(
            (
                models.Q(committee_members__user=user)
                | models.Q(committee_members__email__iexact=user.email)
            )
            & ~models.Q(status=TenderStatus.DRAFT)
            | models.Q(created_by=user)
        ).distinct()
    elif role not in {UserRole.SUPPLIER, UserRole.ADMIN}:
        queryset = queryset.exclude(
            models.Q(status=TenderStatus.DRAFT) & ~models.Q(created_by=user)
        )
    if role == UserRole.SUPPLIER:
        scoped = queryset.filter(
            models.Q(status=TenderStatus.ACTIVE) | models.Q(bids__supplier=user)
        ).distinct()
        profile = getattr(user, 'profile', None)
        supplier_kind = getattr(profile, 'supplier_kind', SupplierKind.COMPANY)
        if supplier_kind == SupplierKind.INDIVIDUAL:
            scoped = scoped.exclude(applicant_type=ApplicantType.COMPANY)
        else:
            scoped = scoped.exclude(applicant_type=ApplicantType.INDIVIDUAL)
        return scoped
    user_scopes = get_user_country_scopes(user)
    if not user_scopes:
        scoped = queryset
    else:
        scoped = queryset.filter(
        models.Q(country_code__in=user_scopes)
        | models.Q(is_international=True)
        | models.Q(scope_type=TenderScopeType.INTERNATIONAL)
        )
    if role != UserRole.SUPPLIER:
        state_scopes = get_user_state_scopes(user)
        if state_scopes:
            state_query = models.Q(created_by=user)
            for state in state_scopes:
                state_query |= models.Q(scope_states__icontains=state)
                state_query |= models.Q(location_states__icontains=state)
            scoped = scoped.filter(state_query)
    return scoped


def generate_staff_credentials(email):
    local_part = email.split(
        '@')[0].replace('.', '').replace('_', '') or 'user'
    username = f'{local_part}-{random.randint(1000, 9999)}'
    password = f'{random.randint(100000, 999999)}-{random.randint(100000, 999999)}'
    return username.lower(), password


def invite_staff_member(*, email, full_name='', role=UserRole.ADMIN, country_scopes=None, state_scopes=None, organization=None, invited_by=None, user_permissions=None):
    username, password = generate_staff_credentials(email)
    user = User.objects.create_user(
        username=username,
        email=email,
        password=password,
        first_name=(full_name.split(maxsplit=1)[0] if full_name else username),
        last_name=(full_name.split(maxsplit=1)[1] if full_name and len(
            full_name.split(maxsplit=1)) > 1 else ''),
        is_staff=True,
        is_superuser=role == UserRole.SUPER_ADMIN,
    )
    profile = ensure_profile(user, role=role)
    profile.country_scopes = normalize_country_scopes(
        country_scopes, fallback='SO')
    profile.state_scopes = normalize_text_scope_values(state_scopes)
    profile.organization = organization or profile.organization
    profile.user_permissions = dict(user_permissions or {})
    profile.must_change_password = True
    profile.save(update_fields=['role', 'country_scopes', 'organization',
                 'state_scopes', 'user_permissions', 'must_change_password', 'company_name', 'phone', 'is_approved'])

    inviter_name = ''
    if invited_by and getattr(invited_by, 'is_authenticated', False):
        inviter_name = invited_by.get_full_name() or invited_by.username

    send_notification_email(
        'E-Tender Account Created',
        (
            f'Hello {full_name or username},\n\n'
            f'Your E-Tender account has been created.\n'
            f'Username: {username}\n'
            f'Temporary password: {password}\n\n'
            f'Created by: {inviter_name or "E-Tender Admin"}\n'
            'Please change your password after signing in and update your profile information.'
        ),
        [email],
    )
    return user, password, profile


def sync_committee_members(tender, members):
    notify_committee = bool(tender.auto_notify_committee and tender.status != TenderStatus.DRAFT)
    tender.committee_members.all().delete()
    for member in members:
        if not member.get('email') or not member.get('name'):
            continue
        email = member['email'].strip().lower()
        name = member['name'].strip()
        member_role = member.get('role') or CommitteePermissionRole.REVIEWER
        user = User.objects.filter(email__iexact=email).first()
        if not user:
            username, password = generate_staff_credentials(email)
            user = User.objects.create_user(
                username=username,
                email=email,
                password=password,
                first_name=name.split(maxsplit=1)[0],
                last_name=name.split(maxsplit=1)[1] if len(
                    name.split(maxsplit=1)) > 1 else '',
                is_staff=True,
            )
            profile = ensure_profile(user, role=UserRole.COMMITTEE_MEMBER)
            profile.country_scopes = normalize_country_scopes(
                [tender.country_code], fallback=tender.country_code)
            profile.state_scopes = normalize_text_scope_values(tender.scope_states)
            profile.organization = tender.organization
            profile.must_change_password = True
            profile.role = UserRole.COMMITTEE_MEMBER
            profile.save(update_fields=[
                         'role', 'country_scopes', 'state_scopes', 'organization', 'must_change_password', 'company_name', 'phone', 'is_approved'])
            subject = 'E-Tender Account Created' if tender.status == TenderStatus.DRAFT else 'Committee Access Created'
            message = (
                f'Hello {name},\n\n'
                f'Your E-Tender account has been created.\n'
                f'Username: {username}\n'
                f'Temporary password: {password}\n\n'
                'Please change your password after signing in.'
            )
            if tender.status != TenderStatus.DRAFT:
                message = (
                    f'Hello {name},\n\n'
                    f'Your committee member account for {tender.reference_number} has been created.\n'
                    f'Username: {username}\n'
                    f'Temporary password: {password}\n\n'
                    'Please change your password after signing in.'
                )
            send_notification_email(subject, message, [email])
        elif not getattr(user, 'is_staff', False):
            user.is_staff = True
            user.save(update_fields=['is_staff'])
            profile = ensure_profile(user, role=UserRole.COMMITTEE_MEMBER)
            profile.role = UserRole.COMMITTEE_MEMBER
            profile.organization = tender.organization
            profile.country_scopes = normalize_country_scopes(
                [tender.country_code], fallback=tender.country_code)
            profile.state_scopes = normalize_text_scope_values(tender.scope_states)
            profile.must_change_password = True
            profile.save(update_fields=[
                'role', 'organization', 'country_scopes', 'state_scopes', 'must_change_password',
            ])
        else:
            profile = ensure_profile(user, role=UserRole.COMMITTEE_MEMBER)
            if profile.role != UserRole.COMMITTEE_MEMBER:
                profile.role = UserRole.COMMITTEE_MEMBER
            profile.organization = tender.organization or profile.organization
            profile.country_scopes = normalize_country_scopes(
                [tender.country_code], fallback=tender.country_code)
            profile.state_scopes = normalize_text_scope_values(tender.scope_states)
            profile.save(update_fields=['role', 'organization', 'country_scopes', 'state_scopes'])
        CommitteeMember.objects.create(
            tender=tender,
            user=user,
            name=name,
            email=email,
            role=member_role,
            is_notified=notify_committee,
            notified_at=timezone.now() if notify_committee else None,
        )


def create_tender_documents(tender, files, metadata):
    for index, file_obj in enumerate(files):
        if file_obj.size > 25 * 1024 * 1024:
            raise ValueError(f'{file_obj.name} exceeds the 25MB limit.')
        meta = metadata[index] if index < len(metadata) else {}
        virus_scan_status = scan_uploaded_file(file_obj)
        TenderDocument.objects.create(
            tender=tender,
            label=meta.get('label') or file_obj.name,
            document_kind=meta.get('document_kind', 'specification'),
            file=file_obj,
            virus_scan_status=virus_scan_status,
            is_digitally_signed=bool(meta.get('is_digitally_signed', False)),
        )


def sync_tender_document_requirements(tender, requirements):
    normalized = []
    seen = set()
    for index, item in enumerate(requirements or [], start=1):
        key = str(item.get('id') or item.get('key') or item.get('name') or item.get('title') or '').strip().lower()
        key = ''.join(char if char.isalnum() else '_' for char in key).strip('_')[:80]
        name = str(item.get('name') or item.get('title') or key or f'Document {index}').strip()
        if not key:
            key = f'document_{index}'
        if key in seen:
            continue
        seen.add(key)
        normalized.append({
            'key': key,
            'name': name[:160],
            'description': str(item.get('description', '')).strip(),
            'required': bool(item.get('required', False)),
            'display_order': index,
        })

    tender.document_requirements.all().delete()
    for item in normalized:
        TenderDocumentRequirement.objects.create(tender=tender, **item)
    return [
        {
            'id': item['key'],
            'title': item['name'],
            'name': item['name'],
            'description': item['description'],
            'required': item['required'],
        }
        for item in normalized
    ]


def sync_tender_lots(tender, lots):
    tender.lots.all().delete()
    created_count = 0
    for lot in lots:
        lot_number = str(lot.get('lot_number', '')).strip()
        title = str(lot.get('title', '')).strip()
        if not lot_number or not title:
            continue
        Lot.objects.create(
            tender=tender,
            lot_number=lot_number,
            title=title,
            description=str(lot.get('description', '')).strip(),
            estimated_value=lot.get('estimated_value') or 0,
            status=lot.get('status') or LotStatus.OPEN,
        )
        created_count += 1
    if created_count and not tender.use_lots:
        tender.use_lots = True
        tender.save(update_fields=['use_lots', 'updated_at'])


def create_bid_documents(bid, files, metadata):
    for index, file_obj in enumerate(files):
        if file_obj.size > 25 * 1024 * 1024:
            raise ValueError(f'{file_obj.name} exceeds the 25MB limit.')
        meta = metadata[index] if index < len(metadata) else {}
        document_type = str(meta.get('document_type') or meta.get('id') or 'support').strip()[:80] or 'support'
        requirement = bid.tender.document_requirements.filter(key=document_type).first()
        if hasattr(file_obj, 'seek'):
            file_obj.seek(0)
        virus_scan_status = scan_uploaded_file(file_obj)
        BidDocument.objects.create(
            bid=bid,
            title=meta.get('title') or file_obj.name,
            document_type=document_type,
            requirement=requirement,
            file=file_obj,
            virus_scan_status=virus_scan_status,
            is_digitally_signed=bool(meta.get('is_digitally_signed', False)),
        )


def get_user_role(user):
    if not user or not user.is_authenticated:
        return None
    if user.is_superuser:
        return UserRole.SUPER_ADMIN
    if user.is_staff:
        profile = getattr(user, 'profile', None)
        if profile and profile.role in PRIVILEGED_ROLES:
            return profile.role
        return UserRole.ADMIN
    profile = getattr(user, 'profile', None)
    return profile.role if profile else UserRole.SUPPLIER


def has_any_role(user, allowed_roles):
    return get_user_role(user) in set(allowed_roles)


def request_ip(request):
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR')
    if forwarded:
        return forwarded.split(',')[0].strip()
    return request.META.get('REMOTE_ADDR', '')


def log_audit(request, action, object_type, object_id, metadata=None):
    payload = dict(metadata or {})
    user = request.user if getattr(
        request, 'user', None) and request.user.is_authenticated else None
    if user and get_user_role(user) != UserRole.SUPPLIER and 'organization_id' not in payload:
        organization = get_user_organization(user, create_missing=False)
        if organization:
            payload['organization_id'] = organization.id
            payload['organization_name'] = organization.name
    AuditLog.objects.create(
        user=user,
        action=action,
        object_type=object_type,
        object_id=str(object_id),
        metadata=payload,
        ip_address=request_ip(request),
    )


def tender_snapshot(tender):
    return {
        'id': tender.id,
        'reference_number': tender.reference_number,
        'title': tender.title,
        'sponsoring_department': tender.sponsoring_department,
        'applicant_type': tender.applicant_type,
        'country_code': tender.country_code,
        'currency_code': tender.currency_code,
        'timezone_name': tender.timezone_name,
        'timezone_offset': tender.timezone_offset,
        'scope_type': tender.scope_type,
        'scope_states': tender.scope_states,
        'scope_cities': tender.scope_cities,
        'status': tender.status,
        'review_duration_days': tender.review_duration_days,
        'review_started_at': tender.review_started_at.isoformat() if tender.review_started_at else None,
        'review_deadline_at': tender.review_deadline_at.isoformat() if tender.review_deadline_at else None,
        'submission_requirements': tender.submission_requirements,
        'closing_at': tender.closing_at.isoformat() if tender.closing_at else None,
        'opening_at': tender.opening_at.isoformat() if tender.opening_at else None,
        'published_at': tender.published_at.isoformat() if tender.published_at else None,
        'cancelled_at': tender.cancelled_at.isoformat() if tender.cancelled_at else None,
        'cancellation_reason': tender.cancellation_reason,
        'is_extended': tender.is_extended,
        'extension_reason': tender.extension_reason,
        'description': tender.description,
        'documents': [
            {
                'id': document.id,
                'label': document.label,
                'document_kind': document.document_kind,
                'file_name': document.file.name.split('/')[-1],
            }
            for document in tender.documents.all()
        ],
    }


def create_tender_version(tender, user=None, change_summary=''):
    latest = tender.versions.order_by('-version_number').first()
    next_version = 1 if not latest else latest.version_number + 1
    return TenderVersion.objects.create(
        tender=tender,
        version_number=next_version,
        changed_by=user,
        change_summary=change_summary,
        snapshot=tender_snapshot(tender),
    )


def snapshot_changes(current_snapshot, previous_snapshot):
    current_snapshot = current_snapshot or {}
    previous_snapshot = previous_snapshot or {}
    keys = sorted(set(current_snapshot.keys()) | set(previous_snapshot.keys()))
    ignored = {'documents'}
    changes = []
    for key in keys:
        if key in ignored:
            continue
        if current_snapshot.get(key) != previous_snapshot.get(key):
            changes.append(key)
    current_docs = current_snapshot.get('documents') or []
    previous_docs = previous_snapshot.get('documents') or []
    if current_docs != previous_docs:
        changes.append('documents')
    return changes


def is_2fa_verified(user, max_age_hours=12):
    profile = getattr(user, 'profile', None)
    if not profile or not profile.two_factor_enabled:
        return True
    if not profile.two_factor_verified_at:
        return False
    return profile.two_factor_verified_at >= timezone.now() - timedelta(hours=max_age_hours)


def create_2fa_challenge(user, channel='email', lifetime_minutes=10):
    code = f'{random.randint(0, 999999):06d}'
    TwoFactorChallenge.objects.filter(
        user=user, consumed_at__isnull=True).update(consumed_at=timezone.now())
    challenge = TwoFactorChallenge.objects.create(
        user=user,
        channel=channel,
        code_hash=make_password(code),
        expires_at=timezone.now() + timedelta(minutes=lifetime_minutes),
    )
    return challenge, code


def verify_2fa_challenge(user, code):
    challenge = (
        TwoFactorChallenge.objects.filter(user=user, consumed_at__isnull=True)
        .order_by('-created_at')
        .first()
    )
    if not challenge:
        return False
    if challenge.expires_at < timezone.now():
        return False
    if not check_password(code, challenge.code_hash):
        return False
    challenge.consumed_at = timezone.now()
    challenge.save(update_fields=['consumed_at'])
    profile = getattr(user, 'profile', None)
    if profile:
        profile.two_factor_verified_at = timezone.now()
        profile.save(update_fields=['two_factor_verified_at'])
    return True


def seed_default_criteria(tender):
    if tender.criteria.exists():
        return
    defaults = [
        ('Price', 40, 1),
        ('Technical', 40, 2),
        ('Experience', 20, 3),
    ]
    for name, weight, order in defaults:
        EvaluationCriteria.objects.create(
            tender=tender,
            name=name,
            weight=weight,
            max_score=100,
            display_order=order,
        )


def recompute_weighted_score(bid):
    criteria = list(bid.tender.criteria.all())
    if not criteria:
        return None

    weighted_total = 0.0
    total_weight = 0.0
    for criterion in criteria:
        avg_score = (
            BidCriterionScore.objects.filter(
                bid=bid, criterion=criterion).aggregate(value=Avg('score'))['value']
            or 0
        )
        normalized = min(max(avg_score / max(criterion.max_score, 1), 0), 1)
        weighted_total += normalized * criterion.weight
        total_weight += criterion.weight

    if total_weight <= 0:
        return 0
    return round((weighted_total / total_weight) * 100, 2)


def upsert_evaluation_from_criteria(bid, evaluated_by):
    weighted_score = recompute_weighted_score(bid)
    if weighted_score is None:
        return None

    default_recommendation = bid.status if bid.status in EvaluationRecommendation.values else EvaluationRecommendation.UNDER_REVIEW

    evaluation, _ = BidEvaluation.objects.get_or_create(
        bid=bid,
        defaults={
            'evaluated_by': evaluated_by,
            'compliance_score': int(weighted_score),
            'technical_score': int(weighted_score),
            'financial_score': int(weighted_score),
            'weighted_score': weighted_score,
            'total_score': weighted_score,
            'recommendation': default_recommendation,
        },
    )
    evaluation.evaluated_by = evaluated_by
    evaluation.weighted_score = weighted_score
    evaluation.total_score = weighted_score
    evaluation.save(update_fields=[
                    'evaluated_by', 'weighted_score', 'total_score', 'evaluated_at'])
    return evaluation


def build_dashboard_overview(user=None):
    now = timezone.now()
    annotated = scope_tender_queryset(
        Tender.objects.annotate(total_bids=Count('bids')).prefetch_related('lots'), user)
    scoped_tenders = list(annotated)
    tender_ids = [tender.id for tender in scoped_tenders]
    organization = get_user_organization(user, create_missing=False)

    status_counts = {
        TenderStatus.REVIEW: 0,
        TenderStatus.ACTIVE: 0,
        TenderStatus.CANCELLED: 0,
        TenderStatus.EVALUATION: 0,
        TenderStatus.AWARDED: 0,
        TenderStatus.NO_AWARDED: 0,
    }
    active = 0
    evaluation = 0
    upcoming = 0
    submissions = 0
    for tender in scoped_tenders:
        status = tender.effective_status
        submissions += tender.total_bids
        if status in status_counts:
            status_counts[status] += 1
        if status == TenderStatus.ACTIVE:
            active += 1
        evaluation_ready = (
            tender.opening_at
            and tender.opening_at <= now
            and not tender.submission_open
            and status not in {
                TenderStatus.DRAFT,
                TenderStatus.REVIEW,
                TenderStatus.PENDING_APPROVAL,
                TenderStatus.CANCELLED,
                TenderStatus.EXPIRED,
                TenderStatus.AWARDED,
            }
        )
        if evaluation_ready:
            evaluation += 1
        if now <= tender.closing_at <= now + timedelta(days=3):
            upcoming += 1

    top_tenders = sorted(
        scoped_tenders, key=lambda tender: tender.total_bids, reverse=True)[:5]
    notifications = []

    latest_bid = Bid.objects.select_related('tender').filter(
        tender_id__in=tender_ids).order_by('-submitted_at').first()
    if latest_bid:
        notifications.append(
            {
                'kind': 'submission',
                'message': f'New bid for {latest_bid.tender.reference_number}',
                'timestamp': latest_bid.submitted_at,
            }
        )

    for tender in sorted(scoped_tenders, key=lambda item: item.closing_at)[:2]:
        if tender.effective_status == TenderStatus.ACTIVE:
            notifications.append(
                {
                    'kind': 'deadline',
                    'message': f'Tender deadline approaching for {tender.reference_number}',
                    'timestamp': tender.closing_at,
                }
            )

    user_profiles = UserProfile.objects.all()
    if organization:
        user_profiles = user_profiles.filter(organization=organization)
    supplier_profiles = user_profiles.filter(role=UserRole.SUPPLIER)
    staff_profiles = user_profiles.exclude(role=UserRole.SUPPLIER)
    awarded_count = status_counts[TenderStatus.AWARDED]
    no_award_count = status_counts[TenderStatus.NO_AWARDED]
    completed_decisions = awarded_count + no_award_count
    average_score = BidEvaluation.objects.filter(
        bid__tender_id__in=tender_ids,
    ).aggregate(avg=Avg('total_score'))['avg'] or 0
    trend_rows = (
        Bid.objects.filter(
            tender_id__in=tender_ids,
            submitted_at__gte=now - timedelta(days=180),
        )
        .annotate(period=TruncMonth('submitted_at'))
        .values('period')
        .annotate(total=Count('id'), suppliers=Count('supplier_id', distinct=True))
        .order_by('period')
    )

    return {
        'stats': {
            'review_tenders': status_counts[TenderStatus.REVIEW],
            'active_tenders': active,
            'upcoming_closing': upcoming,
            'cancelled_tenders': status_counts[TenderStatus.CANCELLED],
            'evaluation_tenders': evaluation,
            'awarded_tenders': awarded_count,
            'users': staff_profiles.count(),
            'no_awarded_tenders': no_award_count,
            'pending_review': evaluation,
            'upcoming_deadlines': upcoming,
            'submissions_received': submissions,
            'open_complaints': Complaint.objects.filter(tender_id__in=tender_ids).exclude(status='resolved').count(),
            'suppliers': supplier_profiles.count(),
        },
        'top_tenders': [
            {
                'id': tender.id,
                'reference_number': tender.reference_number,
                'title': tender.title,
                'status': tender.status,
                'effective_status': tender.effective_status,
                'lots_count': len(tender.lots.all()) if tender.lots_enabled else 0,
                'lots': [
                    {
                        'id': lot.id,
                        'lot_number': lot.lot_number,
                        'title': lot.title,
                        'status': lot.status,
                    }
                    for lot in tender.lots.all()
                ],
                'submission_count': tender.total_bids,
            }
            for tender in top_tenders
        ],
        'reports': {
            'total_bids_per_tender': [
                {
                    'id': tender.id,
                    'reference_number': tender.reference_number,
                    'title': tender.title,
                    'total_bids': tender.total_bids,
                }
                for tender in top_tenders
            ],
            'average_evaluation_score': round(float(average_score), 2),
            'tender_success_rate': round((awarded_count / completed_decisions) * 100, 2) if completed_decisions else 0,
            'supplier_participation_trends': [
                {
                    'period': row['period'].strftime('%b %Y') if row['period'] else '',
                    'bids': row['total'],
                    'suppliers': row['suppliers'],
                }
                for row in trend_rows
            ],
        },
        'notifications': notifications,
    }


def build_supplier_performance():
    suppliers = UserProfile.objects.filter(
        role=UserRole.SUPPLIER).select_related('user')
    output = []
    for profile in suppliers:
        bids = Bid.objects.filter(supplier=profile.user)
        total = bids.count()
        wins = bids.filter(status='awarded').count()
        avg_value = bids.aggregate(
            avg=Avg('evaluation__weighted_score'))['avg'] or 0
        output.append(
            {
                'supplier': profile.user.get_full_name() or profile.user.username,
                'company_name': profile.company_name,
                'total_bids': total,
                'wins': wins,
                'win_rate': round((wins / total) * 100, 2) if total else 0,
                'average_weighted_score': round(avg_value, 2),
            }
        )
    return sorted(output, key=lambda row: row['win_rate'], reverse=True)


def generate_ai_insights_for_tender(tender, replace_previous=False):
    if replace_previous:
        BidAIInsight.objects.filter(tender=tender).delete()

    created = []
    bids = list(tender.bids.prefetch_related('documents', 'evaluation').all())
    required_docs = {BidDocumentType.FINANCIAL,
                     BidDocumentType.TECHNICAL, BidDocumentType.CERTIFICATION}

    for bid in bids:
        submitted_types = {
            document.document_type for document in bid.documents.all()}
        missing = sorted(required_docs - submitted_types)
        if missing:
            created.append(
                BidAIInsight.objects.create(
                    tender=tender,
                    bid=bid,
                    insight_type=AIInsightType.DOCUMENT,
                    severity=AIInsightSeverity.HIGH,
                    message=f'{bid.company_name} is missing required documents: {", ".join(missing)}',
                    evidence={'missing_document_types': missing,
                              'bid_reference': bid.bid_reference},
                )
            )

    grouped = {}
    for bid in bids:
        key = (bid.supplier_id, (bid.company_name or '').strip().lower())
        grouped.setdefault(key, []).append(bid)
    for (_, company_name), duplicate_bids in grouped.items():
        if len(duplicate_bids) < 2:
            continue
        refs = [bid.bid_reference for bid in duplicate_bids]
        created.append(
            BidAIInsight.objects.create(
                tender=tender,
                bid=duplicate_bids[0],
                insight_type=AIInsightType.RISK,
                severity=AIInsightSeverity.MEDIUM,
                message=f'Possible duplicate bids detected for {company_name or "unknown company"}.',
                evidence={'bid_references': refs},
            )
        )

    scored_bids = [bid for bid in bids if getattr(bid, 'evaluation', None)]
    if scored_bids:
        best = max(scored_bids, key=lambda bid: float(
            bid.evaluation.weighted_score or 0))
        created.append(
            BidAIInsight.objects.create(
                tender=tender,
                bid=best,
                insight_type=AIInsightType.COMPARISON,
                severity=AIInsightSeverity.LOW,
                message=f'{best.company_name} currently leads by weighted score.',
                evidence={
                    'bid_reference': best.bid_reference,
                    'weighted_score': float(best.evaluation.weighted_score or 0),
                },
            )
        )

    return created
