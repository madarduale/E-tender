import secrets
from datetime import timedelta
from django.conf import settings
from django.db import models
from django.utils import timezone
from django.contrib.auth.models import User


class UserRole(models.TextChoices):
    SUPER_ADMIN = 'super_admin', 'Super Admin'
    SOURCE_LEADER = 'source_leader', 'Source Leader'
    PROCUREMENT_OFFICER = 'procurement_officer', 'Procurement Officer'
    COMMITTEE_MEMBER = 'committee_member', 'Committee Member'
    ADMIN = 'admin', 'Admin'
    SUPPLIER = 'supplier', 'Supplier'


class TenderStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    REVIEW = 'review', 'Review'
    PENDING_APPROVAL = 'pending_approval', 'Send to Approval'
    ACTIVE = 'active', 'Active'
    CLOSED = 'closed', 'Closed'
    EVALUATION = 'evaluation', 'Evaluation'
    AWARDED = 'awarded', 'Awarded'
    NO_AWARDED = 'no_awarded', 'No Awarded'
    CANCELLED = 'cancelled', 'Cancelled'
    EXPIRED = 'expired', 'Expired'


class TenderDocumentKind(models.TextChoices):
    SPECIFICATION = 'specification', 'Specification'
    TERMS = 'terms', 'Terms & Conditions'
    ADDENDUM = 'addendum', 'Addendum'
    EXTENSION = 'extension', 'Extension Document'
    REFERENCE = 'reference', 'Reference Material'


class SupplierKind(models.TextChoices):
    INDIVIDUAL = 'individual', 'Individual'
    COMPANY = 'company', 'Company'


class ApplicantType(models.TextChoices):
    INDIVIDUAL = 'individual', 'Individuals Only'
    COMPANY = 'company', 'Companies Only'
    BOTH = 'both', 'Individuals and Companies'


class TenderScopeType(models.TextChoices):
    COUNTRY = 'country', 'Country'
    INTERNATIONAL = 'international', 'International'


class CommitteePermissionRole(models.TextChoices):
    CHAIR = 'chair', 'Chair'
    REVIEWER = 'reviewer', 'Reviewer'
    EVALUATOR = 'evaluator', 'Evaluator'
    OBSERVER = 'observer', 'Observer'


class CommitteeDecisionStatus(models.TextChoices):
    PENDING = 'pending', 'Pending'
    ACCEPTED = 'accepted', 'Accepted'
    REJECTED = 'rejected', 'Rejected'
    DELEGATED = 'delegated', 'Delegated'
    COMPLETED = 'completed', 'Completed'


class OpeningPermissionStatus(models.TextChoices):
    PENDING = 'pending', 'Pending'
    GRANTED = 'granted', 'Granted'
    REJECTED = 'rejected', 'Rejected'


class LotStatus(models.TextChoices):
    OPEN = 'open', 'Open'
    CLOSED = 'closed', 'Closed'
    AWARDED = 'awarded', 'Awarded'
    CANCELLED = 'cancelled', 'Cancelled'


class BidDocumentType(models.TextChoices):
    CERTIFICATION = 'certification', 'Certification Upload'
    CV = 'cv', 'CV Upload'
    FINANCIAL = 'financial', 'Financial Proposal Upload'
    TECHNICAL = 'technical', 'Technical Proposal Upload'
    SUPPORT = 'support', 'Other Support Documents'


class ComplaintStatus(models.TextChoices):
    OPEN = 'open', 'Open'
    REVIEWING = 'reviewing', 'Reviewing'
    RESOLVED = 'resolved', 'Resolved'


class BidStatus(models.TextChoices):
    SUBMITTED = 'submitted', 'Submitted'
    UNDER_REVIEW = 'under_review', 'Under Review'
    SHORTLISTED = 'shortlisted', 'Shortlisted'
    REJECTED = 'rejected', 'Rejected'
    AWARDED = 'awarded', 'Awarded'


class EvaluationRecommendation(models.TextChoices):
    UNDER_REVIEW = 'under_review', 'Under Review'
    SHORTLISTED = 'shortlisted', 'Shortlisted'
    REJECTED = 'rejected', 'Rejected'
    AWARDED = 'awarded', 'Awarded'


class NotificationChannel(models.TextChoices):
    EMAIL = 'email', 'Email'
    SMS = 'sms', 'SMS'
    DASHBOARD = 'dashboard', 'Dashboard'


class NotificationStatus(models.TextChoices):
    PENDING = 'pending', 'Pending'
    SENT = 'sent', 'Sent'
    FAILED = 'failed', 'Failed'


class ContractStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    ACTIVE = 'active', 'Active'
    IN_PROGRESS = 'in_progress', 'In Progress'
    COMPLETED = 'completed', 'Completed'
    ON_HOLD = 'on_hold', 'On Hold'


class VirusScanStatus(models.TextChoices):
    PENDING = 'pending', 'Pending'
    CLEAN = 'clean', 'Clean'
    FLAGGED = 'flagged', 'Flagged'


class AIInsightSeverity(models.TextChoices):
    LOW = 'low', 'Low'
    MEDIUM = 'medium', 'Medium'
    HIGH = 'high', 'High'


class AIInsightType(models.TextChoices):
    COMPARISON = 'comparison', 'Bid Comparison'
    DOCUMENT = 'document', 'Document Reader'
    RISK = 'risk', 'Risk Detection'


def default_role_permissions():
        return {
            UserRole.SUPER_ADMIN: {
                'manage_tenders': True,
                'edit_tenders': True,
                'publish_tenders': True,
                'republish_tenders': True,
                'approve_tenders': True,
                'evaluate_bids': True,
                'extend_tenders': True,
                'award_tenders': True,
                'manage_contracts': True,
                'manage_milestones': True,
                'manage_clarifications': True,
                'manage_complaints': True,
            'view_audit_logs': True,
            'manage_organization': True,
        },
            UserRole.ADMIN: {
                'manage_tenders': True,
                'edit_tenders': True,
                'publish_tenders': True,
                'republish_tenders': True,
                'approve_tenders': True,
                'evaluate_bids': True,
                'extend_tenders': True,
                'award_tenders': True,
                'manage_contracts': True,
                'manage_milestones': True,
                'manage_clarifications': True,
                'manage_complaints': True,
            'view_audit_logs': True,
            'manage_organization': True,
        },
            UserRole.SOURCE_LEADER: {
                'manage_tenders': True,
                'edit_tenders': True,
                'publish_tenders': True,
                'republish_tenders': True,
                'approve_tenders': True,
                'evaluate_bids': True,
                'extend_tenders': True,
                'award_tenders': True,
                'manage_contracts': True,
                'manage_milestones': True,
                'manage_clarifications': True,
                'manage_complaints': True,
            'view_audit_logs': False,
            'manage_organization': False,
        },
            UserRole.PROCUREMENT_OFFICER: {
                'manage_tenders': True,
                'edit_tenders': True,
                'publish_tenders': True,
                'republish_tenders': True,
                'approve_tenders': False,
                'evaluate_bids': True,
                'extend_tenders': True,
                'award_tenders': True,
                'manage_contracts': True,
                'manage_milestones': True,
                'manage_clarifications': True,
                'manage_complaints': True,
            'view_audit_logs': False,
            'manage_organization': False,
        },
        UserRole.COMMITTEE_MEMBER: {
            'manage_tenders': False,
            'edit_tenders': False,
            'publish_tenders': False,
            'approve_tenders': False,
            'evaluate_bids': True,
            'extend_tenders': False,
            'award_tenders': False,
            'manage_contracts': False,
            'manage_milestones': False,
            'manage_clarifications': False,
            'manage_complaints': False,
            'view_audit_logs': False,
            'manage_organization': False,
        },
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


class Organization(models.Model):
    owner = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='owned_organizations',
    )
    name = models.CharField(max_length=255, unique=True)
    registration_number = models.CharField(max_length=120, blank=True)
    country_code = models.CharField(max_length=3, default='SO')
    currency_code = models.CharField(max_length=5, default='USD')
    timezone_name = models.CharField(max_length=64, default='Africa/Mogadishu')
    timezone_offset = models.CharField(max_length=16, default='+03:00')
    tagline = models.CharField(max_length=255, blank=True)
    contact_email = models.EmailField(blank=True)
    contact_phone = models.CharField(max_length=60, blank=True)
    website = models.URLField(blank=True)
    address = models.TextField(blank=True)
    departments = models.JSONField(default=list, blank=True)
    role_permissions = models.JSONField(default=default_role_permissions, blank=True)
    logo = models.FileField(
        upload_to='organization_logos/', blank=True, null=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class UserProfile(models.Model):
    user = models.OneToOneField(
        User, on_delete=models.CASCADE, related_name='profile')
    role = models.CharField(
        max_length=20, choices=UserRole.choices, default=UserRole.SUPPLIER)
    supplier_kind = models.CharField(
        max_length=20, choices=SupplierKind.choices, default=SupplierKind.COMPANY)
    application_levels = models.JSONField(default=list, blank=True)
    country_scopes = models.JSONField(default=list, blank=True)
    state_scopes = models.JSONField(default=list, blank=True)
    city_scopes = models.JSONField(default=list, blank=True)
    user_permissions = models.JSONField(default=dict, blank=True)
    organization = models.ForeignKey(
        Organization,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='users',
    )
    company_name = models.CharField(max_length=255, blank=True)
    company_logo = models.FileField(
        upload_to='company_logos/', blank=True, null=True)
    phone = models.CharField(max_length=60, blank=True)
    is_approved = models.BooleanField(default=True)
    must_change_password = models.BooleanField(default=False)
    two_factor_enabled = models.BooleanField(default=False)
    two_factor_method = models.CharField(max_length=20, default='email')
    two_factor_verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['user__username']

    def __str__(self):
        return f'{self.user.username} ({self.role})'


class Tender(models.Model):
    organization = models.ForeignKey(
        Organization,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='tenders',
    )
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_tenders',
    )
    use_lots = models.BooleanField(default=False)
    is_international = models.BooleanField(default=False)
    title = models.CharField(max_length=255)
    reference_number = models.CharField(max_length=60, unique=True)
    sponsoring_department = models.CharField(max_length=255)
    applicant_type = models.CharField(
        max_length=20, choices=ApplicantType.choices, default=ApplicantType.BOTH)
    country_code = models.CharField(max_length=3, default='SO')
    currency_code = models.CharField(max_length=5, default='USD')
    timezone_name = models.CharField(max_length=64, default='Africa/Mogadishu')
    timezone_offset = models.CharField(max_length=16, default='+03:00')
    scope_type = models.CharField(
        max_length=20, choices=TenderScopeType.choices, default=TenderScopeType.COUNTRY)
    scope_states = models.JSONField(default=list, blank=True)
    scope_cities = models.JSONField(default=list, blank=True)
    application_levels = models.JSONField(default=list, blank=True)
    location_country_code = models.CharField(max_length=3, blank=True, default='')
    location_states = models.JSONField(default=list, blank=True)
    location_cities = models.JSONField(default=list, blank=True)
    location_levels = models.JSONField(default=list, blank=True)
    category = models.CharField(max_length=120, blank=True)
    description = models.TextField(blank=True)
    submission_requirements = models.JSONField(default=list, blank=True)
    closing_at = models.DateTimeField()
    opening_at = models.DateTimeField()
    auto_notify_committee = models.BooleanField(default=True)
    review_duration_days = models.PositiveSmallIntegerField(default=1)
    review_started_at = models.DateTimeField(null=True, blank=True)
    review_deadline_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(
        max_length=20, choices=TenderStatus.choices, default=TenderStatus.DRAFT)
    extension_enabled = models.BooleanField(default=False)
    is_extended = models.BooleanField(default=False)
    extension_reason = models.TextField(blank=True)
    extension_updated_at = models.DateTimeField(null=True, blank=True)
    is_republished = models.BooleanField(default=False)
    republish_count = models.PositiveIntegerField(default=0)
    republish_mode = models.CharField(max_length=20, blank=True, default='')
    republished_at = models.DateTimeField(null=True, blank=True)
    no_award_notified_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancellation_reason = models.TextField(blank=True)
    approved_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='approved_tenders',
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    public_slug = models.SlugField(unique=True, max_length=40, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['closing_at', '-created_at']

    def __str__(self):
        return f'{self.reference_number} - {self.title}'

    def save(self, *args, **kwargs):
        if not self.public_slug:
            self.public_slug = secrets.token_hex(6)
        super().save(*args, **kwargs)

    @property
    def effective_status(self):
        if self.status in {
            TenderStatus.CANCELLED,
            TenderStatus.EXPIRED,
            TenderStatus.DRAFT,
            TenderStatus.REVIEW,
            TenderStatus.PENDING_APPROVAL,
            TenderStatus.AWARDED,
            TenderStatus.NO_AWARDED,
        }:
            return self.status
        if self.closing_at <= timezone.now() and self.status == TenderStatus.ACTIVE:
            return TenderStatus.CLOSED
        return self.status

    @property
    def public_submission_url(self):
        return f'/transparency/{self.public_slug}'

    @property
    def lots_enabled(self):
        if self.use_lots:
            return True
        prefetched = getattr(self, '_prefetched_objects_cache', {})
        if 'lots' in prefetched:
            return bool(prefetched['lots'])
        return self.lots.exists()

    @property
    def submission_open(self):
        return self.status == TenderStatus.ACTIVE and timezone.now() <= self.closing_at

    @property
    def evaluation_completed_count(self):
        return self.bids.filter(evaluation__isnull=False).count()

    @property
    def evaluation_deadline_at(self):
        if not self.opening_at:
            return None
        return self.opening_at + timedelta(days=5)

    @property
    def draft_private(self):
        return self.status == TenderStatus.DRAFT

    @property
    def award(self):
        prefetched = getattr(self, '_prefetched_objects_cache', {})
        if 'awards' in prefetched:
            awards = list(prefetched['awards'])
            tender_level_award = next((award for award in awards if award.lot_id is None), None)
            return tender_level_award or (awards[0] if awards else None)

        tender_level_award = self.awards.filter(lot__isnull=True).first()
        return tender_level_award or self.awards.order_by('-awarded_at').first()


class CommitteeMember(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='committee_members')
    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='committee_assignments',
    )
    name = models.CharField(max_length=120)
    email = models.EmailField()
    role = models.CharField(
        max_length=20, choices=CommitteePermissionRole.choices, default=CommitteePermissionRole.REVIEWER)
    decision_status = models.CharField(
        max_length=20, choices=CommitteeDecisionStatus.choices, default=CommitteeDecisionStatus.PENDING)
    decision_reason = models.TextField(blank=True)
    delegated_from = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='delegations',
    )
    accepted_at = models.DateTimeField(null=True, blank=True)
    completed_review_at = models.DateTimeField(null=True, blank=True)
    opening_permission_status = models.CharField(
        max_length=20, choices=OpeningPermissionStatus.choices, default=OpeningPermissionStatus.PENDING)
    opening_permission_at = models.DateTimeField(null=True, blank=True)
    notified_at = models.DateTimeField(null=True, blank=True)
    is_notified = models.BooleanField(default=False)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f'{self.name} ({self.email})'


class TenderDocument(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='documents')
    label = models.CharField(max_length=160)
    document_kind = models.CharField(
        max_length=20, choices=TenderDocumentKind.choices, default=TenderDocumentKind.SPECIFICATION)
    file = models.FileField(upload_to='tender_documents/')
    file_size_bytes = models.PositiveIntegerField(default=0)
    virus_scan_status = models.CharField(
        max_length=20, choices=VirusScanStatus.choices, default=VirusScanStatus.PENDING)
    is_digitally_signed = models.BooleanField(default=False)
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['uploaded_at']

    def __str__(self):
        return self.label

    def save(self, *args, **kwargs):
        if self.file and not self.file_size_bytes:
            self.file_size_bytes = self.file.size
        super().save(*args, **kwargs)


class TenderDocumentRequirement(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='document_requirements')
    key = models.CharField(max_length=80)
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    required = models.BooleanField(default=True)
    display_order = models.PositiveSmallIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['display_order', 'id']
        unique_together = ('tender', 'key')

    def __str__(self):
        return f'{self.tender.reference_number} - {self.name}'


class Lot(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='lots')
    lot_number = models.CharField(max_length=40)
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    estimated_value = models.DecimalField(
        max_digits=14, decimal_places=2, default=0)
    status = models.CharField(
        max_length=20, choices=LotStatus.choices, default=LotStatus.OPEN)

    class Meta:
        ordering = ['lot_number']
        unique_together = ('tender', 'lot_number')

    def __str__(self):
        return f'{self.tender.reference_number} / Lot {self.lot_number}'


class Bid(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='bids')
    lot = models.ForeignKey(
        Lot,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='bids',
    )
    supplier = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='submitted_bids',
    )
    bid_reference = models.CharField(max_length=40, unique=True, blank=True)
    company_name = models.CharField(max_length=255)
    contact_email = models.EmailField()
    contact_phone = models.CharField(max_length=50)
    status = models.CharField(
        max_length=20, choices=BidStatus.choices, default=BidStatus.SUBMITTED)
    encrypted_until_opening = models.BooleanField(default=True)
    is_open_for_evaluation = models.BooleanField(default=False)
    opened_at = models.DateTimeField(null=True, blank=True)
    opened_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='opened_bids',
    )
    submitted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['submitted_at']

    def __str__(self):
        return self.bid_reference or f'Bid for {self.company_name}'

    def save(self, *args, **kwargs):
        if not self.bid_reference:
            self.bid_reference = f'SUB-{self.tender.reference_number}-{secrets.token_hex(2).upper()}'
        super().save(*args, **kwargs)
        evaluation = getattr(self, 'evaluation', None)
        if evaluation:
            target_recommendation = self.status if self.status in EvaluationRecommendation.values else EvaluationRecommendation.UNDER_REVIEW
            if evaluation.recommendation != target_recommendation:
                BidEvaluation.objects.filter(pk=evaluation.pk).update(recommendation=target_recommendation)
                evaluation.recommendation = target_recommendation


class BidDocument(models.Model):
    bid = models.ForeignKey(
        Bid, on_delete=models.CASCADE, related_name='documents')
    document_type = models.CharField(
        max_length=80, choices=BidDocumentType.choices)
    requirement = models.ForeignKey(
        TenderDocumentRequirement,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='bid_documents',
    )
    title = models.CharField(max_length=160)
    file = models.FileField(upload_to='bid_documents/')
    file_size_bytes = models.PositiveIntegerField(default=0)
    virus_scan_status = models.CharField(
        max_length=20, choices=VirusScanStatus.choices, default=VirusScanStatus.PENDING)
    is_digitally_signed = models.BooleanField(default=False)
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['uploaded_at']

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        if self.file and not self.file_size_bytes:
            self.file_size_bytes = self.file.size
        super().save(*args, **kwargs)


class BidEvaluation(models.Model):
    bid = models.OneToOneField(
        Bid, on_delete=models.CASCADE, related_name='evaluation')
    evaluated_by = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name='bid_evaluations')
    compliance_score = models.PositiveSmallIntegerField(default=0)
    technical_score = models.PositiveSmallIntegerField(default=0)
    financial_score = models.PositiveSmallIntegerField(default=0)
    weighted_score = models.DecimalField(
        max_digits=6, decimal_places=2, default=0)
    total_score = models.DecimalField(
        max_digits=5, decimal_places=2, default=0)
    recommendation = models.CharField(
        max_length=20,
        choices=EvaluationRecommendation.choices,
        default=EvaluationRecommendation.UNDER_REVIEW,
    )
    notes = models.TextField(blank=True)
    evaluated_file = models.FileField(
        upload_to='evaluated_bid_files/', blank=True, null=True)
    evaluated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-total_score', '-evaluated_at']

    def __str__(self):
        return f'Evaluation for {self.bid.bid_reference}'

    def save(self, *args, **kwargs):
        self.total_score = round(
            (self.compliance_score + self.technical_score + self.financial_score) / 3,
            2,
        )
        if not self.weighted_score:
            self.weighted_score = self.total_score
        super().save(*args, **kwargs)
        target_status = self.recommendation if self.recommendation in BidStatus.values else BidStatus.UNDER_REVIEW
        if self.bid.status != target_status:
            Bid.objects.filter(pk=self.bid_id).update(status=target_status)
            self.bid.status = target_status


class EvaluationCriteria(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='criteria')
    name = models.CharField(max_length=100)
    weight = models.FloatField()
    max_score = models.PositiveSmallIntegerField(default=100)
    display_order = models.PositiveSmallIntegerField(default=1)

    class Meta:
        ordering = ['display_order', 'id']
        unique_together = ('tender', 'name')

    def __str__(self):
        return f'{self.tender.reference_number} - {self.name}'


class BidCriterionScore(models.Model):
    bid = models.ForeignKey(Bid, on_delete=models.CASCADE,
                            related_name='criterion_scores')
    criterion = models.ForeignKey(
        EvaluationCriteria, on_delete=models.CASCADE, related_name='scores')
    evaluator = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name='criterion_scores')
    score = models.FloatField(default=0)
    comments = models.TextField(blank=True)
    scored_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-scored_at']
        unique_together = ('bid', 'criterion', 'evaluator')

    def __str__(self):
        return f'{self.bid.bid_reference} - {self.criterion.name}'


class Complaint(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='complaints')
    supplier_name = models.CharField(max_length=255)
    supplier_email = models.EmailField()
    summary = models.CharField(max_length=160)
    details = models.TextField()
    status = models.CharField(
        max_length=20, choices=ComplaintStatus.choices, default=ComplaintStatus.OPEN)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return self.summary


class ComplaintResolutionLog(models.Model):
    complaint = models.ForeignKey(
        Complaint, on_delete=models.CASCADE, related_name='resolution_logs')
    updated_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True)
    old_status = models.CharField(
        max_length=20, choices=ComplaintStatus.choices)
    new_status = models.CharField(
        max_length=20, choices=ComplaintStatus.choices)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class TenderVersion(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='versions')
    version_number = models.PositiveIntegerField()
    changed_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True)
    change_summary = models.CharField(max_length=255, blank=True)
    snapshot = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-version_number']
        unique_together = ('tender', 'version_number')

    def __str__(self):
        return f'{self.tender.reference_number} v{self.version_number}'


class AuditLog(models.Model):
    user = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True)
    action = models.CharField(max_length=120)
    object_type = models.CharField(max_length=60)
    object_id = models.CharField(max_length=60)
    metadata = models.JSONField(default=dict, blank=True)
    ip_address = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.action} ({self.object_type}:{self.object_id})'


class NotificationEvent(models.Model):
    recipient = models.CharField(max_length=255)
    event_type = models.CharField(max_length=120)
    channel = models.CharField(
        max_length=20, choices=NotificationChannel.choices, default=NotificationChannel.DASHBOARD)
    message = models.TextField()
    status = models.CharField(
        max_length=20, choices=NotificationStatus.choices, default=NotificationStatus.PENDING)
    scheduled_for = models.DateTimeField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    is_read = models.BooleanField(default=False)
    read_at = models.DateTimeField(null=True, blank=True)
    payload = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class Award(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='awards')
    lot = models.OneToOneField(
        Lot,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='award',
    )
    winning_bid = models.ForeignKey(
        Bid, on_delete=models.SET_NULL, null=True, blank=True, related_name='awards')
    selected_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True)
    decision_notes = models.TextField(blank=True)
    contract_reference = models.CharField(max_length=60, blank=True)
    contract_status = models.CharField(
        max_length=20, choices=ContractStatus.choices, default=ContractStatus.DRAFT)
    contract_progress_percent = models.PositiveSmallIntegerField(default=0)
    awarded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-awarded_at']


class ContractMilestone(models.Model):
    award = models.ForeignKey(
        Award, on_delete=models.CASCADE, related_name='milestones')
    title = models.CharField(max_length=160)
    due_date = models.DateField(null=True, blank=True)
    is_completed = models.BooleanField(default=False)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ['due_date', 'id']


class BidAIInsight(models.Model):
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='ai_insights')
    bid = models.ForeignKey(Bid, on_delete=models.SET_NULL,
                            null=True, blank=True, related_name='ai_insights')
    insight_type = models.CharField(
        max_length=20, choices=AIInsightType.choices)
    severity = models.CharField(
        max_length=20, choices=AIInsightSeverity.choices, default=AIInsightSeverity.MEDIUM)
    message = models.TextField()
    evidence = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class TwoFactorChallenge(models.Model):
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name='two_factor_challenges')
    channel = models.CharField(
        max_length=20, choices=NotificationChannel.choices, default=NotificationChannel.EMAIL)
    code_hash = models.CharField(max_length=255)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class Clarification(models.Model):
    """
    Represents a question or clarification request from a supplier 
    regarding a specific tender, and the subsequent response from the buyer.
    """
    tender = models.ForeignKey(
        Tender, on_delete=models.CASCADE, related_name='clarifications')
    user = models.ForeignKey(settings.AUTH_USER_MODEL,
                             on_delete=models.CASCADE)
    question = models.TextField()
    answer = models.TextField(blank=True, null=True)
    is_public = models.BooleanField(
        default=False, help_text="If true, this clarification is visible to all suppliers.")
    created_at = models.DateTimeField(auto_now_add=True)
    answered_at = models.DateTimeField(blank=True, null=True)

    def __str__(self):
        return f"Clarification for {self.tender.title} by {self.user.username}"
