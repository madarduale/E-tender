from datetime import timedelta

from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework import serializers

from .models import (
    AuditLog,
    Award,
    Bid,
    BidAIInsight,
    BidCriterionScore,
    BidDocument,
    BidEvaluation,
    CommitteeMember,
    Complaint,
    ComplaintResolutionLog,
    ContractMilestone,
    EvaluationCriteria,
    NotificationEvent,
    Organization,
    Lot,
    Tender,
    TenderDocument,
    TenderDocumentRequirement,
    TenderVersion,
    UserProfile,
    Clarification,
)
from .services import (
    get_role_permissions,
    normalize_scope_levels,
    normalize_text_scope_values,
    snapshot_changes,
    supplier_can_apply_to_tender,
    supplier_has_applied_to_tender,
)


class OrganizationSerializer(serializers.ModelSerializer):
    logo_url = serializers.SerializerMethodField()

    class Meta:
        model = Organization
        fields = [
            'id',
            'name',
            'registration_number',
            'country_code',
            'currency_code',
            'timezone_name',
            'timezone_offset',
            'tagline',
            'contact_email',
            'contact_phone',
            'website',
            'address',
            'departments',
            'role_permissions',
            'logo',
            'logo_url',
            'is_active',
            'created_at',
        ]
        read_only_fields = ['id', 'logo_url', 'created_at']

    def get_logo_url(self, obj):
        if not obj.logo:
            return ''
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(obj.logo.url)
        return obj.logo.url


class UserProfileSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)
    country_code = serializers.SerializerMethodField()
    company_logo_url = serializers.SerializerMethodField()

    class Meta:
        model = UserProfile
        fields = [
            'id',
            'role',
            'supplier_kind',
            'country_scopes',
            'country_code',
            'company_name',
            'company_logo_url',
            'phone',
            'is_approved',
            'must_change_password',
            'two_factor_enabled',
            'two_factor_method',
            'full_name',
            'email',
        ]

    def get_full_name(self, obj):
        return obj.user.get_full_name() or obj.user.username

    def get_country_code(self, obj):
        scopes = obj.country_scopes or []
        return scopes[0] if scopes else ''

    def get_company_logo_url(self, obj):
        if not obj.company_logo:
            return ''
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(obj.company_logo.url)
        return obj.company_logo.url


class AuthUserSerializer(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()
    company_name = serializers.SerializerMethodField()
    phone = serializers.SerializerMethodField()
    full_name = serializers.SerializerMethodField()
    country_scopes = serializers.SerializerMethodField()
    state_scopes = serializers.SerializerMethodField()
    city_scopes = serializers.SerializerMethodField()
    application_levels = serializers.SerializerMethodField()
    country_code = serializers.SerializerMethodField()
    company_logo_url = serializers.SerializerMethodField()
    must_change_password = serializers.SerializerMethodField()
    organization = serializers.SerializerMethodField()
    supplier_kind = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'full_name',
                  'role', 'company_name', 'phone', 'is_staff',
                  'country_scopes', 'state_scopes', 'city_scopes', 'application_levels', 'country_code', 'company_logo_url', 'must_change_password', 'organization', 'supplier_kind', 'permissions']

    def get_role(self, obj):
        if obj.is_superuser:
            return 'super_admin'
        if obj.is_staff:
            profile = getattr(obj, 'profile', None)
            if profile and profile.role in {'admin', 'source_leader', 'procurement_officer', 'committee_member'}:
                return profile.role
            return 'admin'
        profile = getattr(obj, 'profile', None)
        return profile.role if profile else 'supplier'

    def get_company_name(self, obj):
        profile = getattr(obj, 'profile', None)
        return profile.company_name if profile else ''

    def get_phone(self, obj):
        profile = getattr(obj, 'profile', None)
        return profile.phone if profile else ''

    def get_full_name(self, obj):
        return obj.get_full_name() or obj.username

    def get_country_scopes(self, obj):
        profile = getattr(obj, 'profile', None)
        return profile.country_scopes if profile else []

    def get_country_code(self, obj):
        profile = getattr(obj, 'profile', None)
        scopes = profile.country_scopes if profile else []
        return scopes[0] if scopes else ''

    def get_state_scopes(self, obj):
        profile = getattr(obj, 'profile', None)
        return getattr(profile, 'state_scopes', []) if profile else []

    def get_city_scopes(self, obj):
        profile = getattr(obj, 'profile', None)
        return getattr(profile, 'city_scopes', []) if profile else []

    def get_application_levels(self, obj):
        profile = getattr(obj, 'profile', None)
        return getattr(profile, 'application_levels', []) if profile else []

    def get_company_logo_url(self, obj):
        profile = getattr(obj, 'profile', None)
        if not profile or not profile.company_logo:
            return ''
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(profile.company_logo.url)
        return profile.company_logo.url

    def get_must_change_password(self, obj):
        profile = getattr(obj, 'profile', None)
        return bool(profile.must_change_password) if profile else False

    def get_supplier_kind(self, obj):
        profile = getattr(obj, 'profile', None)
        return getattr(profile, 'supplier_kind', 'company') if profile else 'company'

    def get_organization(self, obj):
        profile = getattr(obj, 'profile', None)
        if profile and profile.role == 'supplier':
            return None
        organization = profile.organization if profile else None
        if not organization:
            return None
        return OrganizationSerializer(organization, context=self.context).data

    def get_permissions(self, obj):
        return get_role_permissions(obj)


class OrganizationStaffSerializer(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()
    full_name = serializers.SerializerMethodField()
    phone = serializers.SerializerMethodField()
    country_scopes = serializers.SerializerMethodField()
    state_scopes = serializers.SerializerMethodField()
    city_scopes = serializers.SerializerMethodField()
    company_name = serializers.SerializerMethodField()
    must_change_password = serializers.SerializerMethodField()
    user_permissions = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'email',
            'full_name',
            'role',
            'phone',
            'country_scopes',
            'state_scopes',
            'city_scopes',
            'company_name',
            'must_change_password',
            'user_permissions',
            'permissions',
            'is_active',
            'is_staff',
            'is_superuser',
        ]

    def get_role(self, obj):
        return AuthUserSerializer(context=self.context).get_role(obj)

    def get_full_name(self, obj):
        return obj.get_full_name() or obj.username

    def get_phone(self, obj):
        profile = getattr(obj, 'profile', None)
        return getattr(profile, 'phone', '') if profile else ''

    def get_country_scopes(self, obj):
        profile = getattr(obj, 'profile', None)
        return getattr(profile, 'country_scopes', []) if profile else []

    def get_state_scopes(self, obj):
        profile = getattr(obj, 'profile', None)
        return getattr(profile, 'state_scopes', []) if profile else []

    def get_city_scopes(self, obj):
        profile = getattr(obj, 'profile', None)
        return getattr(profile, 'city_scopes', []) if profile else []

    def get_company_name(self, obj):
        profile = getattr(obj, 'profile', None)
        return getattr(profile, 'company_name', '') if profile else ''

    def get_must_change_password(self, obj):
        profile = getattr(obj, 'profile', None)
        return bool(getattr(profile, 'must_change_password', False)) if profile else False

    def get_user_permissions(self, obj):
        profile = getattr(obj, 'profile', None)
        permissions = getattr(profile, 'user_permissions', {}) if profile else {}
        return permissions if isinstance(permissions, dict) else {}

    def get_permissions(self, obj):
        return get_role_permissions(obj)


class CommitteeMemberSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()

    class Meta:
        model = CommitteeMember
        fields = [
            'id',
            'user',
            'user_name',
            'name',
            'email',
            'role',
            'decision_status',
            'decision_reason',
            'delegated_from',
            'accepted_at',
            'completed_review_at',
            'opening_permission_status',
            'opening_permission_at',
            'is_notified',
            'notified_at',
        ]

    def get_user_name(self, obj):
        if not obj.user:
            return ''
        return obj.user.get_full_name() or obj.user.username


class TenderDocumentSerializer(serializers.ModelSerializer):
    file_url = serializers.SerializerMethodField()
    file_name = serializers.SerializerMethodField()
    file_size_mb = serializers.SerializerMethodField()

    class Meta:
        model = TenderDocument
        fields = [
            'id',
            'label',
            'document_kind',
            'file_url',
            'file_name',
            'file_size_mb',
            'virus_scan_status',
            'is_digitally_signed',
            'uploaded_at',
        ]

    def get_file_url(self, obj):
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(obj.file.url)
        return obj.file.url

    def get_file_name(self, obj):
        return obj.file.name.split('/')[-1]

    def get_file_size_mb(self, obj):
        return round(obj.file.size / (1024 * 1024), 2) if obj.file else 0


class TenderDocumentRequirementSerializer(serializers.ModelSerializer):
    title = serializers.CharField(source='name', read_only=True)
    id = serializers.CharField(source='key', read_only=True)

    class Meta:
        model = TenderDocumentRequirement
        fields = [
            'id',
            'key',
            'name',
            'title',
            'description',
            'required',
            'display_order',
        ]


class LotSerializer(serializers.ModelSerializer):
    bid_count = serializers.SerializerMethodField()

    class Meta:
        model = Lot
        fields = ['id', 'tender', 'lot_number', 'title',
                  'description', 'estimated_value', 'status', 'bid_count']
        read_only_fields = ['id', 'tender']

    def get_bid_count(self, obj):
        return obj.bids.count()


class BidDocumentSerializer(serializers.ModelSerializer):
    file_name = serializers.SerializerMethodField()
    file_size_mb = serializers.SerializerMethodField()
    file_url = serializers.SerializerMethodField()

    class Meta:
        model = BidDocument
        fields = [
            'id',
            'document_type',
            'requirement',
            'title',
            'file_url',
            'file_name',
            'file_size_mb',
            'virus_scan_status',
            'is_digitally_signed',
            'uploaded_at',
        ]

    def get_file_name(self, obj):
        return obj.file.name.split('/')[-1]

    def get_file_size_mb(self, obj):
        return round(obj.file.size / (1024 * 1024), 2) if obj.file else 0

    def get_file_url(self, obj):
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(obj.file.url)
        return obj.file.url


class BidEvaluationSerializer(serializers.ModelSerializer):
    evaluated_by_name = serializers.SerializerMethodField()
    evaluated_file_url = serializers.SerializerMethodField()
    evaluated_file_name = serializers.SerializerMethodField()

    class Meta:
        model = BidEvaluation
        fields = [
            'id',
            'compliance_score',
            'technical_score',
            'financial_score',
            'weighted_score',
            'total_score',
            'recommendation',
            'notes',
            'evaluated_file_url',
            'evaluated_file_name',
            'evaluated_at',
            'evaluated_by_name',
        ]

    def get_evaluated_by_name(self, obj):
        return obj.evaluated_by.get_full_name() or obj.evaluated_by.username

    def get_evaluated_file_url(self, obj):
        if not obj.evaluated_file:
            return ''
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(obj.evaluated_file.url)
        return obj.evaluated_file.url

    def get_evaluated_file_name(self, obj):
        if not obj.evaluated_file:
            return ''
        return obj.evaluated_file.name.split('/')[-1]


class BidSerializer(serializers.ModelSerializer):
    documents = BidDocumentSerializer(many=True, read_only=True)
    evaluation = BidEvaluationSerializer(read_only=True)
    supplier_name = serializers.SerializerMethodField()
    lot_id = serializers.IntegerField(source='lot.id', read_only=True)
    lot_number = serializers.CharField(source='lot.lot_number', read_only=True)
    lot_title = serializers.CharField(source='lot.title', read_only=True)

    class Meta:
        model = Bid
        fields = [
            'id',
            'bid_reference',
            'company_name',
            'contact_email',
            'contact_phone',
            'status',
            'encrypted_until_opening',
            'is_open_for_evaluation',
            'opened_at',
            'submitted_at',
            'documents',
            'evaluation',
            'supplier_name',
            'lot_id',
            'lot_number',
            'lot_title',
        ]

    def get_supplier_name(self, obj):
        return obj.company_name or obj.supplier.get_full_name() if getattr(obj, "supplier", None) else obj.company_name


class EvaluationCriteriaSerializer(serializers.ModelSerializer):
    class Meta:
        model = EvaluationCriteria
        fields = ['id', 'tender', 'name',
                  'weight', 'max_score', 'display_order']


class BidCriterionScoreSerializer(serializers.ModelSerializer):
    evaluator_name = serializers.SerializerMethodField()
    criterion_name = serializers.CharField(
        source='criterion.name', read_only=True)

    class Meta:
        model = BidCriterionScore
        fields = [
            'id',
            'bid',
            'criterion',
            'criterion_name',
            'evaluator',
            'evaluator_name',
            'score',
            'comments',
            'scored_at',
        ]
        read_only_fields = ['evaluator']

    def get_evaluator_name(self, obj):
        return obj.evaluator.get_full_name() or obj.evaluator.username

    def get_supplier_name(self, obj):
        if obj.supplier:
            return obj.supplier.get_full_name() or obj.supplier.username
        return ''


class SupplierBidSerializer(BidSerializer):
    tender_id = serializers.IntegerField(source='tender.id', read_only=True)
    tender_title = serializers.CharField(source='tender.title', read_only=True)
    tender_reference = serializers.CharField(
        source='tender.reference_number', read_only=True)
    tender_status = serializers.CharField(
        source='tender.effective_status', read_only=True)
    public_slug = serializers.CharField(
        source='tender.public_slug', read_only=True)
    tender_award = serializers.SerializerMethodField()

    class Meta(BidSerializer.Meta):
        fields = BidSerializer.Meta.fields + [
            'tender_id',
            'tender_title',
            'tender_reference',
            'tender_status',
            'public_slug',
            'tender_award',
        ]

    def get_tender_award(self, obj):
        if obj.lot_id:
            prefetched = getattr(obj.tender, '_prefetched_objects_cache', {})
            awards = list(prefetched.get('awards', []))
            award = next((item for item in awards if item.lot_id == obj.lot_id and item.winning_bid_id == obj.id), None)
            if not award:
                award = obj.tender.awards.filter(lot_id=obj.lot_id, winning_bid_id=obj.id).prefetch_related('milestones').first()
        else:
            prefetched = getattr(obj.tender, '_prefetched_objects_cache', {})
            awards = list(prefetched.get('awards', []))
            award = next((item for item in awards if item.lot_id is None and item.winning_bid_id == obj.id), None)
            if not award:
                award = obj.tender.awards.filter(lot__isnull=True, winning_bid_id=obj.id).prefetch_related('milestones').first()
        if not award:
            return None
        return AwardSerializer(award, context=self.context).data


class TenderVersionSerializer(serializers.ModelSerializer):
    changed_by_name = serializers.SerializerMethodField()
    changes = serializers.SerializerMethodField()

    class Meta:
        model = TenderVersion
        fields = ['id', 'version_number', 'change_summary',
                  'changed_by_name', 'snapshot', 'changes', 'created_at']

    def get_changed_by_name(self, obj):
        if not obj.changed_by:
            return ''
        return obj.changed_by.get_full_name() or obj.changed_by.username

    def get_changes(self, obj):
        previous = (
            obj.tender.versions.filter(version_number__lt=obj.version_number)
            .order_by('-version_number')
            .first()
        )
        return snapshot_changes(obj.snapshot, previous.snapshot if previous else {})


class ClarificationSerializer(serializers.ModelSerializer):
    user = serializers.StringRelatedField()

    class Meta:
        model = Clarification
        fields = ['id', 'tender', 'user', 'question',
                  'answer', 'is_public', 'created_at', 'answered_at']
        read_only_fields = ['id', 'user', 'created_at', 'answered_at']


class TenderSerializer(serializers.ModelSerializer):
    bids_count = serializers.SerializerMethodField()
    tender_number = serializers.CharField(source='reference_number', read_only=True)
    department = serializers.CharField(source='sponsoring_department', read_only=True)
    effective_status = serializers.CharField(read_only=True)
    public_submission_url = serializers.CharField(read_only=True)
    lots_enabled = serializers.BooleanField(read_only=True)
    submission_open = serializers.BooleanField(read_only=True)
    approved_by_name = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    evaluation_deadline_at = serializers.DateTimeField(read_only=True)
    documents = TenderDocumentSerializer(many=True, read_only=True)
    document_requirements = TenderDocumentRequirementSerializer(many=True, read_only=True)
    lots = LotSerializer(many=True, read_only=True)
    versions = TenderVersionSerializer(many=True, read_only=True)
    clarifications = ClarificationSerializer(many=True, read_only=True)
    committee_members = CommitteeMemberSerializer(many=True, read_only=True)

    class Meta:
        model = Tender
        fields = [
            'id',
            'tender_number',
            'reference_number',
            'title',
            'department',
            'sponsoring_department',
            'use_lots',
            'lots_enabled',
            'is_international',
            'scope_type',
            'applicant_type',
            'country_code',
            'currency_code',
            'timezone_name',
            'timezone_offset',
            'scope_states',
            'scope_cities',
            'application_levels',
            'location_country_code',
            'location_states',
            'location_cities',
            'location_levels',
            'category',
            'description',
            'submission_requirements',
            'opening_at',
            'closing_at',
            'auto_notify_committee',
            'review_duration_days',
            'review_started_at',
            'review_deadline_at',
            'status',
            'effective_status',
            'extension_enabled',
            'is_extended',
            'extension_reason',
            'extension_updated_at',
            'is_republished',
            'republish_count',
            'republish_mode',
            'republished_at',
            'cancelled_at',
            'cancellation_reason',
            'created_by',
            'created_by_name',
            'public_slug',
            'public_submission_url',
            'submission_open',
            'approved_by',
            'approved_by_name',
            'approved_at',
            'published_at',
            'created_at',
            'updated_at',
            'bids_count',
            'evaluation_deadline_at',
            'committee_members',
            'documents',
            'document_requirements',
            'lots',
            'versions',
            'clarifications',
        ]
        read_only_fields = [
            'id',
            'public_slug',
            'public_submission_url',
            'effective_status',
            'created_by',
            'created_by_name',
            'approved_by',
            'approved_by_name',
            'approved_at',
            'published_at',
            'created_at',
            'updated_at',
            'bids_count',
        ]

    def get_bids_count(self, obj):
        return obj.bids.count()

    def get_approved_by_name(self, obj):
        if not obj.approved_by:
            return ''
        return obj.approved_by.get_full_name() or obj.approved_by.username

    def get_created_by_name(self, obj):
        if not obj.created_by:
            return ''
        return obj.created_by.get_full_name() or obj.created_by.username

    def validate(self, attrs):
        opening_at = attrs.get('opening_at', getattr(
            self.instance, 'opening_at', None))
        closing_at = attrs.get('closing_at', getattr(
            self.instance, 'closing_at', None))
        use_lots = attrs.get('use_lots', getattr(self.instance, 'use_lots', False))
        review_duration_days = int(attrs.get(
            'review_duration_days', getattr(self.instance, 'review_duration_days', 1)
        ) or 1)
        review_anchor = getattr(self.instance, 'review_started_at', None) or timezone.now()
        attrs['scope_states'] = normalize_text_scope_values(
            attrs.get('scope_states', getattr(self.instance, 'scope_states', []))
        )
        attrs['scope_cities'] = normalize_text_scope_values(
            attrs.get('scope_cities', getattr(self.instance, 'scope_cities', []))
        )
        attrs['location_states'] = normalize_text_scope_values(
            attrs.get('location_states', getattr(self.instance, 'location_states', []))
        )
        attrs['location_cities'] = normalize_text_scope_values(
            attrs.get('location_cities', getattr(self.instance, 'location_cities', []))
        )
        attrs['application_levels'] = normalize_scope_levels(
            attrs.get('application_levels', getattr(self.instance, 'application_levels', [])),
            fallback='international' if attrs.get('is_international', getattr(self.instance, 'is_international', False)) else attrs.get('scope_type', getattr(self.instance, 'scope_type', 'country')),
        )
        attrs['location_levels'] = normalize_scope_levels(
            attrs.get('location_levels', getattr(self.instance, 'location_levels', [])),
            fallback='country',
        )
        raw_location_country = str(
            attrs.get('location_country_code', getattr(self.instance, 'location_country_code', '')) or ''
        ).strip().upper()
        if 'country' in attrs['location_levels']:
            attrs['location_country_code'] = raw_location_country or attrs.get(
                'country_code', getattr(self.instance, 'country_code', '')
            )
        else:
            attrs['location_country_code'] = raw_location_country
        if opening_at and closing_at and opening_at <= closing_at:
            raise serializers.ValidationError({
                'opening_at': 'Opening date must be after the closing date.',
            })
        if closing_at and review_anchor + timedelta(days=review_duration_days) >= closing_at:
            raise serializers.ValidationError({
                'review_duration_days': 'Review duration must finish before the tender closing time.',
            })
        if self.instance and not use_lots and self.instance.lots.exists():
            raise serializers.ValidationError({
                'use_lots': 'Lots are already configured for this tender. Remove the lots first before disabling lot-based bidding.',
            })
        return attrs


class TenderOverviewSerializer(serializers.ModelSerializer):
    total_bids = serializers.SerializerMethodField()
    effective_status = serializers.CharField(read_only=True)
    tender_number = serializers.CharField(source='reference_number', read_only=True)
    department = serializers.CharField(source='sponsoring_department', read_only=True)
    public_submission_url = serializers.CharField(read_only=True)
    lots_enabled = serializers.BooleanField(read_only=True)
    submission_open = serializers.BooleanField(read_only=True)
    latest_bid_activity = serializers.SerializerMethodField()
    evaluation_completed_count = serializers.IntegerField(read_only=True)
    review_deadline_at = serializers.DateTimeField(read_only=True)
    applicant_type = serializers.CharField(read_only=True)
    extension_enabled = serializers.BooleanField(read_only=True)
    is_extended = serializers.BooleanField(read_only=True)
    created_by_name = serializers.SerializerMethodField()
    documents = TenderDocumentSerializer(many=True, read_only=True)
    document_requirements = TenderDocumentRequirementSerializer(many=True, read_only=True)
    lots = LotSerializer(many=True, read_only=True)
    committee_members = CommitteeMemberSerializer(many=True, read_only=True)
    award = serializers.SerializerMethodField()
    awards = serializers.SerializerMethodField()

    class Meta:
        model = Tender
        fields = [
            'id',
            'tender_number',
            'reference_number',
            'title',
            'department',
            'sponsoring_department',
            'use_lots',
            'lots_enabled',
            'scope_type',
            'scope_states',
            'scope_cities',
            'application_levels',
            'location_country_code',
            'location_states',
            'location_cities',
            'location_levels',
            'country_code',
            'currency_code',
            'timezone_name',
            'timezone_offset',
            'category',
            'description',
            'opening_at',
            'closing_at',
            'auto_notify_committee',
            'review_duration_days',
            'status',
            'is_international',
            'applicant_type',
            'created_by',
            'created_by_name',
            'approved_at',
            'review_deadline_at',
            'extension_enabled',
            'is_extended',
            'submission_requirements',
            'document_requirements',
            'documents',
            'lots',
            'committee_members',
            'award',
            'awards',
            'effective_status',
            'public_submission_url',
            'submission_open',
            'total_bids',
            'latest_bid_activity',
            'evaluation_completed_count',
        ]

    def get_total_bids(self, obj):
        return obj.bids.count()

    def get_created_by_name(self, obj):
        if not obj.created_by:
            return ''
        return obj.created_by.get_full_name() or obj.created_by.username

    def get_latest_bid_activity(self, obj):
        recent = obj.bids.order_by('-submitted_at')[:3]
        return [
            {
                'bid_reference': bid.bid_reference,
                'submitted_at': bid.submitted_at,
                'documents_uploaded': bid.documents.count(),
                'status': bid.status,
            }
            for bid in recent
        ]

    def get_award(self, obj):
        award = getattr(obj, 'award', None)
        if not award:
            return None
        return AwardSerializer(award, context=self.context).data

    def get_awards(self, obj):
        awards = obj.awards.all()
        return AwardSerializer(awards, many=True, context=self.context).data


class ComplaintResolutionLogSerializer(serializers.ModelSerializer):
    updated_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ComplaintResolutionLog
        fields = ['id', 'old_status', 'new_status',
                  'notes', 'created_at', 'updated_by_name']

    def get_updated_by_name(self, obj):
        if not obj.updated_by:
            return ''
        return obj.updated_by.get_full_name() or obj.updated_by.username


class ComplaintSerializer(serializers.ModelSerializer):
    tender_reference = serializers.CharField(
        source='tender.reference_number', read_only=True)
    tender_title = serializers.CharField(source='tender.title', read_only=True)
    resolution_logs = ComplaintResolutionLogSerializer(many=True, read_only=True)

    class Meta:
        model = Complaint
        fields = [
            'id',
            'tender',
            'tender_reference',
            'tender_title',
            'supplier_name',
            'supplier_email',
            'summary',
            'details',
            'status',
            'created_at',
            'resolution_logs',
        ]


class AwardSerializer(serializers.ModelSerializer):
    tender_reference = serializers.CharField(
        source='tender.reference_number', read_only=True)
    tender_title = serializers.CharField(source='tender.title', read_only=True)
    lot_number = serializers.CharField(source='lot.lot_number', read_only=True)
    lot_title = serializers.CharField(source='lot.title', read_only=True)
    winning_bid_reference = serializers.CharField(
        source='winning_bid.bid_reference', read_only=True)
    winning_company = serializers.CharField(
        source='winning_bid.company_name', read_only=True)
    selected_by_name = serializers.SerializerMethodField()
    milestones = serializers.SerializerMethodField()

    class Meta:
        model = Award
        fields = [
            'id',
            'tender',
            'tender_reference',
            'tender_title',
            'lot',
            'lot_number',
            'lot_title',
            'winning_bid',
            'winning_bid_reference',
            'winning_company',
            'selected_by',
            'selected_by_name',
            'decision_notes',
            'contract_reference',
            'contract_status',
            'contract_progress_percent',
            'milestones',
            'awarded_at',
        ]
        read_only_fields = ['selected_by']

    def get_selected_by_name(self, obj):
        if not obj.selected_by:
            return ''
        return obj.selected_by.get_full_name() or obj.selected_by.username

    def get_milestones(self, obj):
        milestones = obj.milestones.all()
        return ContractMilestoneSerializer(milestones, many=True).data


class TenderStatisticsSerializer(TenderSerializer):
    bids = BidSerializer(many=True, read_only=True)
    complaints = ComplaintSerializer(many=True, read_only=True)
    complaint_resolution_logs = serializers.SerializerMethodField()
    evaluation_summary = serializers.SerializerMethodField()
    versions = serializers.SerializerMethodField()
    award = AwardSerializer(read_only=True)
    awards = AwardSerializer(many=True, read_only=True)

    class Meta(TenderSerializer.Meta):
        fields = TenderSerializer.Meta.fields + [
            'bids',
            'complaints',
            'complaint_resolution_logs',
            'evaluation_summary',
            'versions',
            'award',
            'awards',
        ]

    def get_evaluation_summary(self, obj):
        return {
            'evaluated_bids': obj.bids.filter(evaluation__isnull=False).count(),
            'awarded_bids': obj.bids.filter(status='awarded').count(),
            'shortlisted_bids': obj.bids.filter(status='shortlisted').count(),
            'rejected_bids': obj.bids.filter(status='rejected').count(),
        }

    def get_complaint_resolution_logs(self, obj):
        logs = [log for complaint in obj.complaints.all()
                for log in complaint.resolution_logs.all()]
        return ComplaintResolutionLogSerializer(logs, many=True).data

    def get_versions(self, obj):
        versions = obj.versions.all()[:10]
        return TenderVersionSerializer(versions, many=True).data


class PublicTenderSerializer(serializers.ModelSerializer):
    effective_status = serializers.CharField(read_only=True)
    documents = TenderDocumentSerializer(many=True, read_only=True)
    document_requirements = TenderDocumentRequirementSerializer(many=True, read_only=True)
    submission_open = serializers.BooleanField(read_only=True)
    lots_enabled = serializers.BooleanField(read_only=True)
    lots = LotSerializer(many=True, read_only=True)
    award = serializers.SerializerMethodField()
    awards = AwardSerializer(many=True, read_only=True)
    tender_number = serializers.CharField(source='reference_number', read_only=True)
    can_apply = serializers.SerializerMethodField()
    apply_block_reason = serializers.SerializerMethodField()
    has_applied = serializers.SerializerMethodField()
    applied_bid_id = serializers.SerializerMethodField()
    applied_lot_ids = serializers.SerializerMethodField()

    class Meta:
        model = Tender
        fields = [
            'id',
            'tender_number',
            'title',
            'reference_number',
            'sponsoring_department',
            'use_lots',
            'lots_enabled',
            'is_international',
            'scope_type',
            'application_levels',
            'applicant_type',
            'country_code',
            'location_country_code',
            'currency_code',
            'timezone_name',
            'timezone_offset',
            'scope_states',
            'scope_cities',
            'location_states',
            'location_cities',
            'location_levels',
            'description',
            'submission_requirements',
            'document_requirements',
            'closing_at',
            'opening_at',
            'review_deadline_at',
            'is_extended',
            'is_republished',
            'republish_count',
            'republish_mode',
            'republished_at',
            'cancelled_at',
            'cancellation_reason',
            'status',
            'effective_status',
            'public_slug',
            'documents',
            'lots',
            'award',
            'awards',
            'submission_open',
            'can_apply',
            'apply_block_reason',
            'has_applied',
            'applied_bid_id',
            'applied_lot_ids',
        ]

    def _supplier_application_status(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        return supplier_can_apply_to_tender(obj, user)

    def get_can_apply(self, obj):
        can_apply, _ = self._supplier_application_status(obj)
        return can_apply

    def get_apply_block_reason(self, obj):
        _, reason = self._supplier_application_status(obj)
        return reason

    def get_has_applied(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        return supplier_has_applied_to_tender(obj, user)

    def get_applied_bid_id(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        if not user or not getattr(user, 'is_authenticated', False):
            return None
        bid = obj.bids.filter(supplier=user).order_by('submitted_at', 'id').first()
        return bid.id if bid else None

    def get_applied_lot_ids(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        if not user or not getattr(user, 'is_authenticated', False):
            return []
        return list(obj.bids.filter(supplier=user, lot__isnull=False).values_list('lot_id', flat=True))

    def get_award(self, obj):
        award = getattr(obj, 'award', None)
        if not award:
            return None
        return AwardSerializer(award, context=self.context).data


class AuditLogSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = ['id', 'user_name', 'action', 'object_type',
                  'object_id', 'metadata', 'ip_address', 'created_at']

    def get_user_name(self, obj):
        if not obj.user:
            return 'Anonymous'
        return obj.user.email or obj.user.username


class ContractMilestoneSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContractMilestone
        fields = ['id', 'award', 'title', 'due_date', 'is_completed', 'notes']


class NotificationEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationEvent
        fields = [
            'id',
            'recipient',
            'event_type',
            'channel',
            'message',
            'status',
            'scheduled_for',
            'sent_at',
            'is_read',
            'read_at',
            'payload',
            'created_at',
        ]


class BidAIInsightSerializer(serializers.ModelSerializer):
    class Meta:
        model = BidAIInsight
        fields = ['id', 'tender', 'bid', 'insight_type',
                  'severity', 'message', 'evidence', 'created_at']
