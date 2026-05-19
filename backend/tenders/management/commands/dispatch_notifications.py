from django.core.management.base import BaseCommand
from django.utils import timezone

from tenders.models import NotificationChannel, NotificationEvent, NotificationStatus
from tenders.notifications import send_notification_email


class Command(BaseCommand):
    help = 'Dispatch due scheduled notification events (email/sms/dashboard placeholders).'

    def handle(self, *args, **options):
        now = timezone.now()
        pending = NotificationEvent.objects.filter(
            status=NotificationStatus.PENDING,
            scheduled_for__isnull=False,
            scheduled_for__lte=now,
        ).order_by('scheduled_for')[:500]

        sent = 0
        failed = 0
        for event in pending:
            try:
                if event.channel == NotificationChannel.EMAIL:
                    result = send_notification_email(
                        subject=event.event_type,
                        message=event.message,
                        recipients=[event.recipient],
                    )
                    event.status = NotificationStatus.SENT if result else NotificationStatus.FAILED
                elif event.channel == NotificationChannel.SMS:
                    # Placeholder for an SMS gateway integration.
                    event.status = NotificationStatus.SENT
                else:
                    event.status = NotificationStatus.SENT

                event.sent_at = timezone.now()
                event.save(update_fields=['status', 'sent_at'])
                if event.status == NotificationStatus.SENT:
                    sent += 1
                else:
                    failed += 1
            except Exception:
                event.status = NotificationStatus.FAILED
                event.save(update_fields=['status'])
                failed += 1

        self.stdout.write(self.style.SUCCESS(
            f'Dispatched notifications: sent={sent}, failed={failed}'))
