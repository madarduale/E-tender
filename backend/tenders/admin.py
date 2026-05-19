from django.contrib import admin

from .models import (
    AuditLog,
    Award,
    Bid,
    BidAIInsight,
    BidCriterionScore,
    BidDocument,
    BidEvaluation,
    ComplaintResolutionLog,
    CommitteeMember,
    Complaint,
    EvaluationCriteria,
    ContractMilestone,
    Lot,
    NotificationEvent,
    Organization,
    TenderVersion,
    Tender,
    TenderDocument,
    UserProfile,
)


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'role', 'company_name', 'phone', 'is_approved')
    list_filter = ('role', 'is_approved')
    search_fields = ('user__username', 'user__email', 'company_name')


class CommitteeMemberInline(admin.TabularInline):
    model = CommitteeMember
    extra = 1


class TenderDocumentInline(admin.TabularInline):
    model = TenderDocument
    extra = 1


class LotInline(admin.TabularInline):
    model = Lot
    extra = 1


@admin.register(Tender)
class TenderAdmin(admin.ModelAdmin):
    list_display = ('reference_number', 'title',
                    'sponsoring_department', 'status', 'closing_at')
    list_filter = ('status', 'sponsoring_department', 'category')
    search_fields = ('reference_number', 'title', 'sponsoring_department')
    inlines = [CommitteeMemberInline, TenderDocumentInline, LotInline]


class BidDocumentInline(admin.TabularInline):
    model = BidDocument
    extra = 0


@admin.register(Bid)
class BidAdmin(admin.ModelAdmin):
    list_display = ('bid_reference', 'company_name', 'supplier',
                    'tender', 'status', 'submitted_at')
    search_fields = ('bid_reference', 'company_name', 'contact_email')
    list_filter = ('tender', 'status')
    inlines = [BidDocumentInline]


@admin.register(BidEvaluation)
class BidEvaluationAdmin(admin.ModelAdmin):
    list_display = ('bid', 'evaluated_by', 'total_score',
                    'recommendation', 'evaluated_at')
    list_filter = ('recommendation',)
    search_fields = ('bid__bid_reference', 'bid__company_name',
                     'evaluated_by__username')


@admin.register(Complaint)
class ComplaintAdmin(admin.ModelAdmin):
    list_display = ('summary', 'tender', 'supplier_name',
                    'status', 'created_at')
    list_filter = ('status',)
    search_fields = ('summary', 'supplier_name', 'supplier_email')


@admin.register(Organization)
class OrganizationAdmin(admin.ModelAdmin):
    list_display = ('name', 'country_code', 'currency_code',
                    'timezone_name', 'is_active')
    list_filter = ('country_code', 'currency_code', 'is_active')
    search_fields = ('name',)


@admin.register(EvaluationCriteria)
class EvaluationCriteriaAdmin(admin.ModelAdmin):
    list_display = ('name', 'tender', 'weight', 'max_score', 'display_order')
    list_filter = ('tender',)
    search_fields = ('name', 'tender__reference_number')


@admin.register(BidCriterionScore)
class BidCriterionScoreAdmin(admin.ModelAdmin):
    list_display = ('bid', 'criterion', 'evaluator', 'score', 'scored_at')
    list_filter = ('criterion', 'evaluator')
    search_fields = ('bid__bid_reference', 'criterion__name')


@admin.register(TenderVersion)
class TenderVersionAdmin(admin.ModelAdmin):
    list_display = ('tender', 'version_number', 'changed_by',
                    'change_summary', 'created_at')
    list_filter = ('tender',)
    search_fields = ('tender__reference_number', 'change_summary')


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ('action', 'object_type', 'object_id',
                    'user', 'ip_address', 'created_at')
    list_filter = ('action', 'object_type')
    search_fields = ('action', 'object_type', 'object_id',
                     'user__username', 'user__email')


@admin.register(NotificationEvent)
class NotificationEventAdmin(admin.ModelAdmin):
    list_display = ('event_type', 'recipient', 'channel',
                    'status', 'created_at', 'sent_at')
    list_filter = ('channel', 'status')
    search_fields = ('recipient', 'event_type')


@admin.register(Award)
class AwardAdmin(admin.ModelAdmin):
    list_display = ('tender', 'winning_bid', 'contract_reference',
                    'contract_status', 'contract_progress_percent', 'awarded_at')
    list_filter = ('contract_status',)
    search_fields = ('tender__reference_number',
                     'winning_bid__bid_reference', 'contract_reference')


@admin.register(ContractMilestone)
class ContractMilestoneAdmin(admin.ModelAdmin):
    list_display = ('award', 'title', 'notes',
                    'due_date', 'is_completed')
    list_filter = ('is_completed',)
    search_fields = ('award__tender__reference_number',
                     'award__winning_bid__bid_reference', 'title')


@admin.register(BidAIInsight)
class BidAIInsightAdmin(admin.ModelAdmin):
    list_display = ('tender', 'bid', 'insight_type', 'severity', 'created_at')
    list_filter = ('insight_type', 'severity')
    search_fields = ('tender__reference_number',
                     'bid__bid_reference', 'message')


@admin.register(ComplaintResolutionLog)
class ComplaintResolutionLogAdmin(admin.ModelAdmin):
    list_display = ('complaint', 'old_status', 'new_status',
                    'updated_by', 'created_at')
    list_filter = ('old_status', 'new_status')
    search_fields = ('complaint__summary', 'notes')
