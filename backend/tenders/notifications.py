from datetime import datetime, time, timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from .models import CommitteeMember, NotificationChannel, NotificationEvent, NotificationStatus


def send_notification_email(subject, message, recipients):
    unique_recipients = sorted({email for email in recipients if email})
    if not unique_recipients:
        return 0
    sent_count = send_mail(
        subject,
        message,
        settings.DEFAULT_FROM_EMAIL,
        unique_recipients,
        fail_silently=True,
    )
    now = timezone.now()
    for email in unique_recipients:
        NotificationEvent.objects.create(
            recipient=email,
            event_type=subject,
            channel=NotificationChannel.EMAIL,
            message=message,
            status=NotificationStatus.SENT if sent_count else NotificationStatus.FAILED,
            sent_at=now if sent_count else None,
            payload={'subject': subject},
        )
    return sent_count


def create_notification_event(recipient, event_type, message, channel=NotificationChannel.DASHBOARD, payload=None, scheduled_for=None, status_override=None):
    return NotificationEvent.objects.create(
        recipient=recipient,
        event_type=event_type,
        channel=channel,
        message=message,
        status=status_override or (NotificationStatus.PENDING if scheduled_for else NotificationStatus.SENT),
        scheduled_for=scheduled_for,
        sent_at=None if scheduled_for else timezone.now(),
        payload=payload or {},
    )


def create_dashboard_notification(recipient, event_type, message, payload=None):
    create_notification_event(
        recipient=recipient,
        event_type=event_type,
        channel=NotificationChannel.DASHBOARD,
        message=message,
        payload=payload,
    )


def _unique_recipients(recipients):
    seen = set()
    unique = []
    for recipient in recipients or []:
        value = str(recipient or '').strip()
        if not value:
            continue
        key = value.lower()
        if key in seen:
            continue
        seen.add(key)
        unique.append(value)
    return unique


def bulk_notify_recipients(
    recipients,
    *,
    subject,
    message,
    event_type,
    payload=None,
    include_email=True,
    include_dashboard=True,
    when=None,
):
    unique_recipients = _unique_recipients(recipients)
    if not unique_recipients:
        return 0

    if include_dashboard:
        for recipient in unique_recipients:
            create_notification_event(
                recipient=recipient,
                event_type=event_type,
                channel=NotificationChannel.DASHBOARD,
                message=message,
                payload=payload,
                scheduled_for=when,
            )

    if include_email:
        if when:
            for recipient in unique_recipients:
                create_notification_event(
                    recipient=recipient,
                    event_type=subject,
                    channel=NotificationChannel.EMAIL,
                    message=message,
                    payload=payload or {'subject': subject},
                    scheduled_for=when,
                )
            return len(unique_recipients)
        send_notification_email(subject, message, unique_recipients)
    return len(unique_recipients)


def notify_tender_creator_action(tender, *, subject, event_type, message, actor_user=None, actor_email=''):
    creator = getattr(tender, 'created_by', None)
    if not creator:
        return
    if actor_user and creator.pk == actor_user.pk:
        return
    creator_email = getattr(creator, 'email', '') or ''
    if actor_email and creator_email and creator_email.lower() == actor_email.lower():
        return
    recipient = creator_email or getattr(creator, 'username', '')
    payload = {
        'tender_id': tender.id,
        'reference_number': tender.reference_number,
        'organization_id': tender.organization_id,
    }
    if recipient:
        create_dashboard_notification(
            recipient=recipient,
            event_type=event_type,
            message=message,
            payload=payload,
        )
    if creator_email:
        send_notification_email(subject, message, [creator_email])


def collect_tender_supplier_emails(tender, bids=None, exclude_bid_ids=None):
    bids = bids if bids is not None else tender.bids.all()
    excluded = {int(value) for value in (exclude_bid_ids or []) if str(value).isdigit()}
    emails = []
    seen = set()
    for bid in bids:
        if bid.id in excluded:
            continue
        for candidate in [
            getattr(getattr(bid, 'supplier', None), 'email', ''),
            getattr(bid, 'contact_email', ''),
        ]:
            value = str(candidate or '').strip()
            if not value:
                continue
            key = value.lower()
            if key in seen:
                continue
            seen.add(key)
            emails.append(value)
            break
    return emails


def notify_award_result(tender, award, winning_bid, losing_bids=None):
    winning_email = getattr(getattr(winning_bid, 'supplier', None), 'email', '') or getattr(winning_bid, 'contact_email', '')
    losing_bids = list(losing_bids or [])
    losing_emails = collect_tender_supplier_emails(
        tender,
        bids=losing_bids or tender.bids.exclude(pk=winning_bid.pk),
        exclude_bid_ids=[winning_bid.pk],
    )
    committee_message = (
        f'Tender {tender.reference_number} has been awarded to {winning_bid.company_name}. '
        f'Contract status: {award.contract_status.replace("_", " ")}.'
    )
    queue_tender_notification(
        tender,
        event_type='tender_awarded',
        subject=f'Award Decision: {tender.reference_number}',
        message=committee_message,
    )

    if winning_email:
        bulk_notify_recipients(
            [winning_email],
            subject=f'You won: {tender.reference_number}',
            message=(
                f'Congratulations. Your bid {winning_bid.bid_reference} was selected for tender '
                f'{tender.reference_number}. Contract reference: {award.contract_reference or "Not set yet"}.'
            ),
            event_type='tender_awarded_winner',
            payload={
                'tender_id': tender.id,
                'award_id': award.id,
                'bid_id': winning_bid.id,
                'winning': True,
            },
        )

    if losing_emails:
        bulk_notify_recipients(
            losing_emails,
            subject=f'Not selected: {tender.reference_number}',
            message=(
                f'Your bid for tender {tender.reference_number} was not selected. '
                f'The winner is {winning_bid.company_name}.'
            ),
            event_type='tender_awarded_rejected',
            payload={
                'tender_id': tender.id,
                'award_id': award.id,
                'winning_bid_id': winning_bid.id,
                'winning': False,
            },
        )


def notify_tender_republished(tender, bids, mode):
    supplier_emails = collect_tender_supplier_emails(tender, bids=bids)
    message = (
        f'Tender {tender.reference_number} was republished. '
        f'Previous bids were cleared and a new cycle has started ({mode}).'
    )
    queue_tender_notification(
        tender,
        event_type='tender_republished',
        subject=f'Tender Republished: {tender.reference_number}',
        message=message,
    )
    if supplier_emails:
        bulk_notify_recipients(
            supplier_emails,
            subject=f'Republished tender: {tender.reference_number}',
            message=message,
            event_type='tender_republished',
            payload={
                'tender_id': tender.id,
                'reference_number': tender.reference_number,
                'organization_id': tender.organization_id,
                'republished': True,
                'mode': mode,
            },
        )


def schedule_contract_milestone_reminders(award):
    if not award:
        return 0
    milestones = list(award.milestones.filter(due_date__isnull=False))
    if not milestones:
        return 0

    tender = award.tender
    winner_email = getattr(getattr(award.winning_bid, 'supplier', None), 'email', '') or getattr(award.winning_bid, 'contact_email', '')
    committee_emails = []
    seen = set()
    for member in tender.committee_members.all():
        email = str(getattr(member, 'email', '') or '').strip()
        if email and email.lower() not in seen:
            seen.add(email.lower())
            committee_emails.append(email)
    recipients = [email for email in [winner_email, *committee_emails] if email]
    if not recipients:
        return 0

    now = timezone.now()
    created = 0
    for milestone in milestones:
        due_at = datetime.combine(milestone.due_date, time(hour=9, minute=0))
        if timezone.is_naive(due_at):
            due_at = timezone.make_aware(due_at, timezone.get_current_timezone())
        for offset, label in [(timedelta(days=1), 'due_tomorrow'), (timedelta(hours=2), 'due_soon')]:
            when = due_at - offset
            if when <= now:
                continue
            bulk_notify_recipients(
                recipients,
                subject=f'Milestone reminder: {tender.reference_number}',
                message=(
                    f'Milestone "{milestone.title}" for tender {tender.reference_number} '
                    f'is due on {milestone.due_date:%Y-%m-%d}.'
                ),
                event_type=f'contract_milestone_{label}',
                payload={
                    'tender_id': tender.id,
                    'award_id': award.id,
                    'milestone_id': milestone.id,
                    'due_date': milestone.due_date.isoformat(),
                },
                when=when,
            )
            created += 1
    return created


def create_sms_placeholder(recipient, event_type, message, payload=None):
    return NotificationEvent.objects.create(
        recipient=recipient,
        event_type=event_type,
        channel=NotificationChannel.SMS,
        message=message,
        status=NotificationStatus.PENDING,
        payload=payload or {},
    )


def queue_tender_notification(tender, event_type, subject, message, when=None, include_email=True, include_dashboard=True):
    payload = {
        'tender_id': tender.id,
        'reference_number': tender.reference_number,
        'organization_id': tender.organization_id,
    }
    recipients = []
    dashboard_recipients = set()
    delegated_parent_ids = CommitteeMember.objects.filter(
        tender=tender,
        delegated_from__isnull=False,
    ).values_list('delegated_from_id', flat=True)
    active_members = tender.committee_members.exclude(id__in=delegated_parent_ids)
    for member in active_members:
        if member.email and member.email not in recipients:
            recipients.append(member.email)
        if include_dashboard:
            recipient_key = member.email or member.name
            if recipient_key in dashboard_recipients:
                continue
            dashboard_recipients.add(recipient_key)
            create_notification_event(
                recipient=recipient_key,
                event_type=event_type,
                message=message,
                payload=payload,
                scheduled_for=when,
            )
    creator_email = getattr(getattr(tender, 'created_by', None), 'email', '') or ''
    creator_recipient = creator_email or getattr(getattr(tender, 'created_by', None), 'username', '')
    if creator_email and creator_email not in recipients:
        recipients.append(creator_email)
    if include_dashboard and creator_recipient and creator_recipient not in dashboard_recipients:
        create_notification_event(
            recipient=creator_recipient,
            event_type=event_type,
            message=message,
            payload=payload,
            scheduled_for=when,
        )
    if include_email and recipients:
        if when:
            for email in recipients:
                create_notification_event(
                    recipient=email,
                    event_type=subject,
                    channel=NotificationChannel.EMAIL,
                    message=message,
                    payload=payload,
                    scheduled_for=when,
                )
        else:
            send_notification_email(subject, message, recipients)


def _reminder_schedule(start_at, end_at):
    if not start_at or not end_at or start_at >= end_at:
        return []
    schedule = []
    cursor = start_at + timedelta(days=2)
    while cursor < end_at - timedelta(days=1):
        schedule.append(cursor)
        cursor += timedelta(days=2)
    final_day = end_at - timedelta(days=1)
    if final_day > start_at:
        schedule.append(final_day)
    return sorted({item for item in schedule if item > timezone.now()})


def schedule_review_notifications(tender):
    if not tender.review_started_at or not tender.review_deadline_at:
        return 0
    created = 0
    for when in _reminder_schedule(tender.review_started_at, tender.review_deadline_at):
        queue_tender_notification(
            tender,
            event_type='review_reminder',
            subject=f'Review reminder: {tender.reference_number}',
            message=(
                f'Tender {tender.reference_number} is in review. '
                f'Review deadline: {tender.review_deadline_at:%Y-%m-%d %H:%M}.'
            ),
            when=when,
        )
        created += 1
    return created


def schedule_evaluation_notifications(tender):
    if not tender.opening_at:
        return 0
    end_at = tender.opening_at + timedelta(days=5)
    created = 0
    queue_tender_notification(
        tender,
        event_type='evaluation_open',
        subject=f'Opening time reached: {tender.reference_number}',
        message=(
            f'Tender {tender.reference_number} reached opening time. '
            f'The evaluation window closes on {end_at:%Y-%m-%d %H:%M}.'
        ),
        when=tender.opening_at if tender.opening_at > timezone.now() else None,
    )
    created += 1
    for when in _reminder_schedule(tender.opening_at, end_at):
        queue_tender_notification(
            tender,
            event_type='evaluation_reminder',
            subject=f'Evaluation reminder: {tender.reference_number}',
            message=(
                f'Evaluation is still pending for {tender.reference_number}. '
                f'Please complete the tender review before {end_at:%Y-%m-%d %H:%M}.'
            ),
            when=when,
        )
        created += 1
    return created


def schedule_tender_deadline_notifications(tender):
    now = timezone.now()
    schedules = [
        ('deadline_reminder_24h', tender.closing_at -
         timedelta(hours=24), 'Tender closes in 24 hours.'),
        ('deadline_reminder_2h', tender.closing_at -
         timedelta(hours=2), 'Tender closes in 2 hours.'),
    ]
    created = 0
    for event_type, when, text in schedules:
        if when <= now:
            continue
        queue_tender_notification(
            tender,
            event_type=event_type,
            subject=f'Deadline reminder: {tender.reference_number}',
            message=f'{text} Reference: {tender.reference_number}',
            when=when,
        )
        created += 1
    return created
