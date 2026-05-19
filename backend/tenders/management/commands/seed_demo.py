from django.contrib.auth.models import User
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.utils import timezone

from tenders.models import (
    AIInsightSeverity,
    AIInsightType,
    Bid,
    BidDocument,
    BidEvaluation,
    BidStatus,
    BidAIInsight,
    CommitteeMember,
    Complaint,
    ComplaintResolutionLog,
    ContractMilestone,
    Award,
    EvaluationRecommendation,
    NotificationChannel,
    NotificationEvent,
    Lot,
    Tender,
    TenderDocument,
    TenderStatus,
    TenderVersion,
    Clarification,
    UserRole,
)
from tenders.services import ensure_profile, create_tender_version, log_audit


def seed_demo_data():
    admin_user, _ = User.objects.get_or_create(
        username='admin@etender.local',
        defaults={
            'email': 'admin@etender.local',
            'first_name': 'System',
            'last_name': 'Administrator',
            'is_staff': True,
            'is_superuser': True,
        },
    )
    admin_user.set_password('Admin123!')
    admin_user.save()
    ensure_profile(admin_user, role=UserRole.ADMIN,
                   company_name='E-Tender Admin Office')
    admin_user.profile.country_scopes = ['SO']
    admin_user.profile.must_change_password = False
    admin_user.profile.save(
        update_fields=['country_scopes', 'must_change_password'])

    procurement_user, _ = User.objects.get_or_create(
        username='procurement@etender.local',
        defaults={
            'email': 'procurement@etender.local',
            'first_name': 'Muna',
            'last_name': 'Ali',
            'is_staff': True,
        },
    )
    procurement_user.set_password('Procure123!')
    procurement_user.save()
    ensure_profile(procurement_user, role=UserRole.PROCUREMENT_OFFICER,
                   company_name='Procurement Directorate')
    procurement_user.profile.country_scopes = ['SO']
    procurement_user.profile.must_change_password = True
    procurement_user.profile.save(
        update_fields=['country_scopes', 'must_change_password'])

    committee_user, _ = User.objects.get_or_create(
        username='committee@etender.local',
        defaults={
            'email': 'committee@etender.local',
            'first_name': 'Ahmed',
            'last_name': 'Omar',
            'is_staff': True,
        },
    )
    committee_user.set_password('Committee123!')
    committee_user.save()
    ensure_profile(committee_user, role=UserRole.COMMITTEE_MEMBER,
                   company_name='Evaluation Committee')
    committee_user.profile.country_scopes = ['SO']
    committee_user.profile.must_change_password = True
    committee_user.profile.save(
        update_fields=['country_scopes', 'must_change_password'])

    supplier_specs = [
        ('supplier.one@etender.local', 'Ayan Hassan', 'Bluewave Systems'),
        ('supplier.two@etender.local', 'Omar Ali', 'Horn Telecom'),
        ('supplier.three@etender.local', 'Safa Noor', 'Eastlink Technologies'),
        ('supplier.four@etender.local', 'Hodan Yusuf', 'North Star Trading'),
    ]
    suppliers = []
    for email, name, company in supplier_specs:
        first_name, last_name = name.split(maxsplit=1)
        supplier, _ = User.objects.get_or_create(
            username=email,
            defaults={
                'email': email,
                'first_name': first_name,
                'last_name': last_name,
            },
        )
        supplier.set_password('Supplier123!')
        supplier.save()
        ensure_profile(supplier, role=UserRole.SUPPLIER,
                       company_name=company, phone='+252 61 000 0000')
        supplier.profile.country_scopes = ['SO']
        supplier.profile.must_change_password = False
        supplier.profile.save(
            update_fields=['country_scopes', 'must_change_password'])
        suppliers.append(supplier)

    from tenders.models import Organization

    org, _ = Organization.objects.get_or_create(
        name='E-Tender Public Procurement Authority',
        defaults={
            'country_code': 'SO',
            'currency_code': 'USD',
            'timezone_name': 'Africa/Mogadishu',
        },
    )

    now = timezone.now()
    tender_specs = [
        {
            'title': 'Premium Spa Towel Supply',
            'reference_number': 'LUXE-2026-002',
            'department': 'LUXE BD | Towel & Lifestyle',
            'category': 'Hospitality',
            'status': TenderStatus.ACTIVE,
            'opening_offset': 6,
            'closing_offset': 7,
            'bids': 12,
        },
        {
            'title': 'Eco-Friendly Bamboo Robes',
            'reference_number': 'LUXE-2026-003',
            'department': 'LUXE BD | Towel & Lifestyle',
            'category': 'Sustainability',
            'status': TenderStatus.ACTIVE,
            'opening_offset': 18,
            'closing_offset': 19,
            'bids': 4,
        },
        {
            'title': 'Luxury Lifestyle Amenities',
            'reference_number': 'LUXE-2026-004',
            'department': 'LUXE BD | Towel & Lifestyle',
            'category': 'Hospitality',
            'status': TenderStatus.CANCELLED,
            'opening_offset': -3,
            'closing_offset': -2,
            'bids': 8,
        },
        {
            'title': 'Global IT Equipment Supply Tender',
            'reference_number': 'GITE-2026-010',
            'department': 'Information Technology',
            'category': 'Technology',
            'status': TenderStatus.EVALUATION,
            'opening_offset': -10,
            'closing_offset': -9,
            'bids': 6,
        },
        {
            'title': 'Network Infrastructure Upgrade',
            'reference_number': 'NET-2026-014',
            'department': 'Technology Operations',
            'category': 'Infrastructure',
            'status': TenderStatus.EXPIRED,
            'opening_offset': -35,
            'closing_offset': -34,
            'bids': 3,
        },
        {
            'title': 'Public Cloud Hosting Services',
            'reference_number': 'CLOUD-2026-018',
            'department': 'Digital Transformation Office',
            'category': 'IT Services',
            'status': TenderStatus.PENDING_APPROVAL,
            'opening_offset': 14,
            'closing_offset': 15,
            'bids': 2,
        },
    ]

    for spec in tender_specs:
        tender, created = Tender.objects.get_or_create(
            reference_number=spec['reference_number'],
            defaults={
                'organization': org,
                'title': spec['title'],
                'sponsoring_department': spec['department'],
                'category': spec['category'],
                'description': f"Procurement workflow for {spec['title'].lower()} with structured technical and financial submissions.",
                'closing_at': now + timezone.timedelta(days=spec['closing_offset']),
                'opening_at': now + timezone.timedelta(days=spec['opening_offset']),
                'auto_notify_committee': True,
                'status': spec['status'],
                'published_at': now if spec['status'] != TenderStatus.DRAFT else None,
                'approved_by': procurement_user if spec['status'] in {TenderStatus.ACTIVE, TenderStatus.EVALUATION, TenderStatus.AWARDED, TenderStatus.CLOSED} else None,
                'approved_at': now if spec['status'] in {TenderStatus.ACTIVE, TenderStatus.EVALUATION, TenderStatus.AWARDED, TenderStatus.CLOSED} else None,
            },
        )
        if not created:
            tender.organization = tender.organization or org
            tender.title = spec['title']
            tender.sponsoring_department = spec['department']
            tender.category = spec['category']
            tender.description = f"Procurement workflow for {spec['title'].lower()} with structured technical and financial submissions."
            tender.closing_at = now + \
                timezone.timedelta(days=spec['closing_offset'])
            tender.opening_at = now + \
                timezone.timedelta(days=spec['opening_offset'])
            tender.auto_notify_committee = True
            tender.status = spec['status']
            if spec['status'] != TenderStatus.DRAFT and not tender.published_at:
                tender.published_at = now
            tender.save()

        for idx, name in enumerate(['Ann Parker', 'Mark Chen', 'Safia Noor'], start=1):
            committee_member = CommitteeMember.objects.filter(
                tender=tender,
                name=name,
                email=f'committee{idx}@example.com',
            ).first()
            if not committee_member:
                CommitteeMember.objects.create(
                    tender=tender,
                    name=name,
                    email=f'committee{idx}@example.com',
                    is_notified=True,
                )

        if not tender.documents.exists():
            for label, kind in [('Tender Specification', 'specification'), ('Terms and Conditions', 'terms')]:
                doc = TenderDocument(
                    tender=tender, label=label, document_kind=kind)
                doc.file.save(
                    f'{tender.reference_number.lower()}-{kind}.txt',
                    ContentFile(f'{label} for {tender.title}'.encode()),
                    save=True,
                )

        if not TenderVersion.objects.filter(tender=tender).exists():
            create_tender_version(
                tender, user=procurement_user, change_summary='Seeded tender baseline')

        lot_specs = [
            ('1', 'Core Supply Package', 250000, 'open'),
            ('2', 'Optional Expansion Package', 120000, 'open'),
        ]
        for lot_number, title, estimated_value, lot_status in lot_specs:
            Lot.objects.get_or_create(
                tender=tender,
                lot_number=lot_number,
                defaults={
                    'title': title,
                    'description': f'{title} for {tender.title}.',
                    'estimated_value': estimated_value,
                    'status': lot_status,
                },
            )

        for bid_index in range(1, spec['bids'] + 1):
            supplier = suppliers[(bid_index - 1) % len(suppliers)]
            bid = Bid.objects.filter(
                tender=tender, supplier=supplier).order_by('id').first()
            if not bid:
                bid = Bid.objects.create(
                    tender=tender,
                    supplier=supplier,
                    company_name=supplier.profile.company_name,
                    contact_email=supplier.email,
                    contact_phone=supplier.profile.phone,
                    status=BidStatus.SUBMITTED,
                )
            if not bid.bid_reference:
                bid.save()

            if not bid.documents.exists():
                bid_doc = BidDocument(
                    bid=bid,
                    document_type='technical',
                    title='technical_proposal.pdf',
                )
                bid_doc.file.save(
                    f'{bid.bid_reference.lower()}-tech.pdf',
                    ContentFile(b'proposal'),
                    save=True,
                )

            if spec['status'] == TenderStatus.EVALUATION and bid_index <= 3:
                BidEvaluation.objects.update_or_create(
                    bid=bid,
                    defaults={
                        'evaluated_by': admin_user,
                        'compliance_score': 78 + bid_index,
                        'technical_score': 82 + bid_index,
                        'financial_score': 74 + bid_index,
                        'recommendation': (
                            EvaluationRecommendation.AWARDED if bid_index == 1 else
                            EvaluationRecommendation.SHORTLISTED if bid_index == 2 else
                            EvaluationRecommendation.REJECTED
                        ),
                        'notes': 'Seeded evaluation outcome for demonstration.',
                    },
                )

        if spec['status'] == TenderStatus.EVALUATION:
            award_bid = tender.bids.first()
            if award_bid and not Award.objects.filter(tender=tender).exists():
                award = Award.objects.create(
                    tender=tender,
                    winning_bid=award_bid,
                    selected_by=admin_user,
                    decision_notes='Seeded award decision for workflow testing.',
                    contract_reference=f'CTR-{tender.reference_number}',
                    contract_status='active',
                    contract_progress_percent=35,
                )
                tender.status = TenderStatus.AWARDED
                tender.save(update_fields=['status', 'updated_at'])
                create_tender_version(
                    tender, user=procurement_user, change_summary='Tender awarded during seed')
                ContractMilestone.objects.get_or_create(
                    award=award,
                    title='Kickoff meeting',
                    defaults={'due_date': now.date(
                    ) + timezone.timedelta(days=5), 'notes': 'Initial project kickoff.'},
                )
                ContractMilestone.objects.get_or_create(
                    award=award,
                    title='First delivery',
                    defaults={'due_date': now.date() + timezone.timedelta(days=15),
                              'notes': 'First service delivery checkpoint.'},
                )

        if spec['status'] in {TenderStatus.EVALUATION, TenderStatus.ACTIVE}:
            complaint = Complaint.objects.filter(
                tender=tender,
                supplier_name='Bluewave Systems',
                summary='Clarification request on award timeline',
            ).first()
            if not complaint:
                complaint = Complaint.objects.create(
                    tender=tender,
                    supplier_name='Bluewave Systems',
                    supplier_email='contracts@bluewave.test',
                    summary='Clarification request on award timeline',
                    details='Supplier requested more visibility into the post-opening evaluation schedule.',
                    status='reviewing',
                )
            if not complaint.resolution_logs.exists():
                ComplaintResolutionLog.objects.create(
                    complaint=complaint,
                    updated_by=procurement_user,
                    old_status='open',
                    new_status='reviewing',
                    notes='Complaint moved into review for demonstration purposes.',
                )

        clarification = Clarification.objects.filter(
            tender=tender,
            user=suppliers[0],
            question='Can you confirm whether alternate brands are acceptable?',
        ).first()
        if not clarification:
            Clarification.objects.create(
                tender=tender,
                user=suppliers[0],
                question='Can you confirm whether alternate brands are acceptable?',
                answer='Yes, provided the proposal meets the minimum specification requirements.',
                is_public=True,
                answered_at=now,
            )

        clarification = Clarification.objects.filter(
            tender=tender,
            user=suppliers[1],
            question='Is local delivery required?',
        ).first()
        if not clarification:
            Clarification.objects.create(
                tender=tender,
                user=suppliers[1],
                question='Is local delivery required?',
                answer='',
                is_public=False,
            )

        if not tender.ai_insights.exists():
            first_bid = tender.bids.first()
            if first_bid:
                BidAIInsight.objects.create(
                    tender=tender,
                    bid=first_bid,
                    insight_type=AIInsightType.RISK,
                    severity=AIInsightSeverity.MEDIUM,
                    message='Seeded risk insight for workflow testing.',
                    evidence={'source': 'seed_demo',
                              'tender': tender.reference_number},
                )

        notification = NotificationEvent.objects.filter(
            recipient='admin',
            event_type='seed_demo_summary',
            channel=NotificationChannel.DASHBOARD,
        ).first()
        if not notification:
            NotificationEvent.objects.create(
                recipient='admin',
                event_type='seed_demo_summary',
                channel=NotificationChannel.DASHBOARD,
                message=f'Demo data seeded for {tender.reference_number}',
                status='sent',
                payload={'tender_id': tender.id,
                         'reference_number': tender.reference_number},
                sent_at=now,
            )

        log_audit(
            type('Request', (), {'user': admin_user,
                 'META': {}, 'method': 'POST'})(),
            'seeded_tender_demo',
            'tender',
            tender.id,
            {'reference_number': tender.reference_number},
        )

    return len(tender_specs)


class Command(BaseCommand):
    help = 'Seed demo tender, bid, complaint, user, and evaluation data.'

    def handle(self, *args, **options):
        created = seed_demo_data()
        self.stdout.write(self.style.SUCCESS(
            f'Seeded {created} tender records.'))
