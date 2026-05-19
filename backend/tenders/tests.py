import json

from django.contrib.auth.models import User
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.test.client import BOUNDARY, MULTIPART_CONTENT, encode_multipart
from django.urls import reverse
from django.utils import timezone
from rest_framework.authtoken.models import Token

from .models import AuditLog, Award, Bid, BidEvaluation, BidStatus, CommitteeDecisionStatus, CommitteeMember, CommitteePermissionRole, ContractMilestone, ContractStatus, Lot, LotStatus, NotificationEvent, OpeningPermissionStatus, SupplierKind, Tender, TenderStatus, UserRole, VirusScanStatus
from .services import EICAR_SIGNATURE, ensure_profile, get_role_permissions, get_user_organization


class TenderApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username='admin@example.com',
            email='admin@example.com',
            password='Admin123!',
            is_staff=True,
        )
        ensure_profile(self.admin, role=UserRole.ADMIN)
        self.admin_token = Token.objects.create(user=self.admin)

        self.supplier = User.objects.create_user(
            username='supplier@example.com',
            email='supplier@example.com',
            password='Supplier123!',
            first_name='Supplier',
            last_name='User',
        )
        ensure_profile(
            self.supplier,
            role=UserRole.SUPPLIER,
            company_name='Bluewave Systems',
            phone='+252000000',
        )
        self.supplier_token = Token.objects.create(user=self.supplier)

    def auth_header(self, token):
        return {'HTTP_AUTHORIZATION': f'Token {token.key}'}

    def test_create_and_publish_tender(self):
        response = self.client.post(
            reverse('tender-list-create'),
            {
                'title': 'IT Equipment Supply',
                'reference_number': 'GITE-2026-010',
                'sponsoring_department': 'Information Technology',
                'category': 'Technology',
                'description': 'Procurement for laptops and peripherals.',
                'closing_at': (timezone.now() + timezone.timedelta(days=5)).isoformat(),
                'opening_at': (timezone.now() + timezone.timedelta(days=6)).isoformat(),
                'status': TenderStatus.DRAFT,
                'committee_members': json.dumps([{'name': 'Ann Parker', 'email': 'ann@example.com'}]),
                'documents_meta': json.dumps([{'label': 'Tender Specification', 'document_kind': 'specification'}]),
                'submission_requirements': json.dumps([{'id': 'technical', 'title': 'Technical Proposal', 'description': 'Upload the technical response.', 'required': True}]),
                'documents': SimpleUploadedFile('spec.txt', b'specification'),
            },
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 201)
        tender = Tender.objects.get(reference_number='GITE-2026-010')
        self.assertEqual(tender.submission_requirements[0]['id'], 'technical')
        self.assertEqual(tender.documents.first().virus_scan_status, VirusScanStatus.CLEAN)
        self.assertFalse(tender.committee_members.first().is_notified)
        review = self.client.post(
            reverse('tender-start-review', args=[tender.id]),
            {'review_duration_days': 3},
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(review.status_code, 200)
        tender.refresh_from_db()
        self.assertTrue(tender.committee_members.first().is_notified)
        tender.committee_members.update(
            decision_status=CommitteeDecisionStatus.COMPLETED,
            completed_review_at=timezone.now(),
        )
        submit = self.client.post(reverse('tender-submit-approval', args=[tender.id]), **self.auth_header(self.admin_token))
        self.assertEqual(submit.status_code, 200)
        approve = self.client.post(reverse('tender-approve', args=[tender.id]), **self.auth_header(self.admin_token))
        self.assertEqual(approve.status_code, 200)
        publish = self.client.post(reverse('tender-publish', args=[tender.id]), **self.auth_header(self.admin_token))
        self.assertEqual(publish.status_code, 200)
        tender.refresh_from_db()
        self.assertEqual(tender.status, TenderStatus.ACTIVE)
        self.assertGreaterEqual(len(mail.outbox), 3)

    def test_creator_receives_committee_notifications_and_emails(self):
        organization = get_user_organization(self.admin, create_missing=True)
        committee_user = User.objects.create_user(
            username='review-member@example.com',
            email='review-member@example.com',
            password='Committee123!',
            is_staff=True,
        )
        committee_profile = ensure_profile(committee_user, role=UserRole.COMMITTEE_MEMBER)
        committee_profile.organization = organization
        committee_profile.save(update_fields=['organization'])

        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Creator Notification Tender',
            reference_number='CREATOR-NOTIFY-001',
            sponsoring_department='IT',
            category='Technology',
            description='Notification coverage',
            closing_at=timezone.now() + timezone.timedelta(days=4),
            opening_at=timezone.now() + timezone.timedelta(days=5),
            status=TenderStatus.DRAFT,
        )
        tender.committee_members.create(
            user=committee_user,
            name='Review Member',
            email=committee_user.email,
            role='reviewer',
        )

        response = self.client.post(
            reverse('tender-start-review', args=[tender.id]),
            {'review_duration_days': 2},
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(
            NotificationEvent.objects.filter(
                recipient=self.admin.email,
                channel='dashboard',
                event_type='tender_review_started',
            ).exists()
        )
        self.assertIn(self.admin.email, mail.outbox[-1].to)
        self.assertIn(committee_user.email, mail.outbox[-1].to)

    def test_creator_receives_committee_action_notifications_and_emails(self):
        organization = get_user_organization(self.admin, create_missing=True)
        committee_user = User.objects.create_user(
            username='committee-action@example.com',
            email='committee-action@example.com',
            password='Committee123!',
            is_staff=True,
        )
        committee_profile = ensure_profile(committee_user, role=UserRole.COMMITTEE_MEMBER)
        committee_profile.organization = organization
        committee_profile.save(update_fields=['organization'])
        committee_token = Token.objects.create(user=committee_user)

        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Creator Action Notification Tender',
            reference_number='CREATOR-ACTION-001',
            sponsoring_department='IT',
            category='Technology',
            description='Committee action coverage',
            closing_at=timezone.now() + timezone.timedelta(days=4),
            opening_at=timezone.now() + timezone.timedelta(days=5),
            status=TenderStatus.REVIEW,
        )
        tender.committee_members.create(
            user=committee_user,
            name='Committee Action Member',
            email=committee_user.email,
            role='reviewer',
        )

        accept = self.client.post(
            reverse('tender-committee-respond', args=[tender.id]),
            {'action': 'accept'},
            content_type='application/json',
            **self.auth_header(committee_token),
        )
        self.assertEqual(accept.status_code, 200, accept.content)
        self.assertTrue(
            NotificationEvent.objects.filter(
                recipient=self.admin.email,
                channel='dashboard',
                event_type='committee_accepted_update',
            ).exists()
        )
        self.assertTrue(
            any(
                self.admin.email in message.to and message.subject == f'Committee accepted: {tender.reference_number}'
                for message in mail.outbox
            )
        )

        reviewed = self.client.post(
            reverse('tender-committee-complete-review', args=[tender.id]),
            **self.auth_header(committee_token),
        )
        self.assertEqual(reviewed.status_code, 200, reviewed.content)
        self.assertTrue(
            NotificationEvent.objects.filter(
                recipient=self.admin.email,
                channel='dashboard',
                event_type='committee_reviewed_update',
            ).exists()
        )
        self.assertTrue(
            any(
                self.admin.email in message.to and message.subject == f'Committee reviewed: {tender.reference_number}'
                for message in mail.outbox
            )
        )

    def test_review_duration_cannot_exceed_closing_date(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Short Close Tender',
            reference_number='REVIEW-LIMIT-001',
            sponsoring_department='IT',
            category='Technology',
            description='Review window guard',
            closing_at=timezone.now() + timezone.timedelta(hours=18),
            opening_at=timezone.now() + timezone.timedelta(days=2),
            status=TenderStatus.DRAFT,
        )

        response = self.client.post(
            reverse('tender-start-review', args=[tender.id]),
            {'review_duration_days': 2},
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('closing date', response.json()['detail'].lower())

    def test_tender_creation_rejects_review_duration_that_reaches_closing_time(self):
        response = self.client.post(
            reverse('tender-list-create'),
            {
                'title': 'Invalid Review Window',
                'reference_number': 'INVALID-REVIEW-001',
                'sponsoring_department': 'Information Technology',
                'category': 'Technology',
                'description': 'Should fail',
                'closing_at': (timezone.now() + timezone.timedelta(days=2)).isoformat(),
                'opening_at': (timezone.now() + timezone.timedelta(days=3)).isoformat(),
                'status': TenderStatus.DRAFT,
                'review_duration_days': 2,
            },
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('review duration', response.content.decode().lower())

    def test_tender_creation_rejects_opening_time_not_after_closing_time(self):
        closing_at = timezone.now() + timezone.timedelta(days=2)
        response = self.client.post(
            reverse('tender-list-create'),
            {
                'title': 'Invalid Opening Window',
                'reference_number': 'INVALID-OPENING-001',
                'sponsoring_department': 'Information Technology',
                'category': 'Technology',
                'description': 'Should fail',
                'closing_at': closing_at.isoformat(),
                'opening_at': closing_at.isoformat(),
                'status': TenderStatus.DRAFT,
                'review_duration_days': 1,
            },
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('opening date must be after the closing date', response.content.decode().lower())

    def test_non_draft_tender_can_replace_documents_before_publish(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Pre Publish Edit Tender',
            reference_number='DOC-EDIT-001',
            sponsoring_department='IT',
            category='Technology',
            description='Document replacement',
            closing_at=timezone.now() + timezone.timedelta(days=5),
            opening_at=timezone.now() + timezone.timedelta(days=6),
            status=TenderStatus.REVIEW,
        )
        original_document = tender.documents.create(
            label='Original Document',
            document_kind='terms',
            file=SimpleUploadedFile('original.txt', b'original'),
        )

        payload = encode_multipart(
            BOUNDARY,
            {
                'delete_document_ids': json.dumps([original_document.id]),
                'documents_meta': json.dumps([{'label': 'Updated Document', 'document_kind': 'reference'}]),
                'documents': SimpleUploadedFile('updated.txt', b'updated'),
            },
        )
        response = self.client.patch(
            reverse('tender-update', args=[tender.id]),
            payload,
            content_type=MULTIPART_CONTENT,
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        tender.refresh_from_db()
        self.assertEqual(tender.documents.count(), 1)
        self.assertEqual(tender.documents.first().label, 'Updated Document')

    def test_forgot_password_sets_temporary_password_and_sends_email(self):
        response = self.client.post(
            reverse('auth-forgot-password'),
            {'identifier': self.admin.email},
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.profile.must_change_password)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('Temporary password', mail.outbox[0].body)

    def test_committee_reviewer_can_answer_clarification(self):
        organization = get_user_organization(self.admin, create_missing=True)
        reviewer = User.objects.create_user(
            username='clar-reviewer@example.com',
            email='clar-reviewer@example.com',
            password='Committee123!',
            is_staff=True,
        )
        reviewer_profile = ensure_profile(reviewer, role=UserRole.COMMITTEE_MEMBER)
        reviewer_profile.organization = organization
        reviewer_profile.save(update_fields=['organization'])
        reviewer_token = Token.objects.create(user=reviewer)

        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Clarification Answer Tender',
            reference_number='CLAR-ANSWER-001',
            sponsoring_department='IT',
            category='Technology',
            description='Clarification answering',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        tender.committee_members.create(
            user=reviewer,
            name='Clarification Reviewer',
            email=reviewer.email,
            role='reviewer',
        )
        clarification = tender.clarifications.create(
            user=self.supplier,
            question='Who can answer this?',
            is_public=True,
        )

        response = self.client.post(
            reverse('clarification-answer', args=[clarification.id]),
            {'answer': 'Assigned reviewers can answer supplier clarifications.'},
            content_type='application/json',
            **self.auth_header(reviewer_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        clarification.refresh_from_db()
        self.assertTrue(clarification.answer)

    def test_committee_observer_cannot_complete_review(self):
        organization = get_user_organization(self.admin, create_missing=True)
        observer = User.objects.create_user(
            username='observer@example.com',
            email='observer@example.com',
            password='Committee123!',
            is_staff=True,
        )
        observer_profile = ensure_profile(observer, role=UserRole.COMMITTEE_MEMBER)
        observer_profile.organization = organization
        observer_profile.save(update_fields=['organization'])
        observer_token = Token.objects.create(user=observer)

        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Observer Permission Tender',
            reference_number='ROLE-OBSERVER-001',
            sponsoring_department='IT',
            category='Technology',
            description='Committee role enforcement',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.REVIEW,
        )
        tender.committee_members.create(
            user=observer,
            name='Observer',
            email=observer.email,
            role='observer',
            decision_status=CommitteeDecisionStatus.ACCEPTED,
        )

        response = self.client.post(
            reverse('tender-committee-complete-review', args=[tender.id]),
            **self.auth_header(observer_token),
        )
        self.assertEqual(response.status_code, 403)

    def test_supplier_bid_submission_requires_supplier_auth_and_sends_email(self):
        tender = Tender.objects.create(
            title='Global IT Equipment Supply Tender',
            reference_number='GITE-2026-011',
            sponsoring_department='IT',
            category='Technology',
            description='Demo',
            closing_at=timezone.now() + timezone.timedelta(days=4),
            opening_at=timezone.now() + timezone.timedelta(days=5),
            status=TenderStatus.ACTIVE,
        )
        response = self.client.post(
            reverse('public-tender-submit', args=[tender.public_slug]),
            {
                'company_name': 'Bluewave Systems',
                'contact_email': 'hello@bluewave.test',
                'contact_phone': '+252000000',
                'documents_meta': json.dumps([{'title': 'Technical Proposal', 'document_type': 'technical'}]),
                'documents': SimpleUploadedFile('technical.pdf', b'binary-data'),
            },
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(response.status_code, 201)
        bid = Bid.objects.get()
        self.assertEqual(bid.supplier, self.supplier)
        self.assertEqual(bid.documents.first().virus_scan_status, VirusScanStatus.CLEAN)
        self.assertEqual(len(mail.outbox), 1)

    def test_uploaded_tender_document_with_eicar_signature_is_flagged(self):
        response = self.client.post(
            reverse('tender-list-create'),
            {
                'title': 'Flagged Document Tender',
                'reference_number': 'FLAG-DOC-001',
                'sponsoring_department': 'Information Technology',
                'category': 'Technology',
                'description': 'Virus scan coverage',
                'closing_at': (timezone.now() + timezone.timedelta(days=5)).isoformat(),
                'opening_at': (timezone.now() + timezone.timedelta(days=6)).isoformat(),
                'status': TenderStatus.DRAFT,
                'documents_meta': json.dumps([{'label': 'Flagged Document', 'document_kind': 'reference'}]),
                'documents': SimpleUploadedFile('eicar.txt', EICAR_SIGNATURE),
            },
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 201, response.content)
        tender = Tender.objects.get(reference_number='FLAG-DOC-001')
        self.assertEqual(tender.documents.first().virus_scan_status, VirusScanStatus.FLAGGED)

    def test_lot_enabled_tender_requires_lot_selection_and_supports_lot_award(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Multi Lot ICT Tender',
            reference_number='GITE-2026-LOT',
            sponsoring_department='IT',
            category='Technology',
            description='Lot-enabled tender',
            use_lots=True,
            closing_at=timezone.now() + timezone.timedelta(days=4),
            opening_at=timezone.now() + timezone.timedelta(days=5),
            status=TenderStatus.ACTIVE,
        )
        lot = Lot.objects.create(
            tender=tender,
            lot_number='LOT-1',
            title='Networking Equipment',
            description='Routers and switches',
            estimated_value=5000,
        )

        missing_lot = self.client.post(
            reverse('public-tender-submit', args=[tender.public_slug]),
            {
                'company_name': 'Bluewave Systems',
                'contact_email': 'hello@bluewave.test',
                'contact_phone': '+252000000',
                'documents_meta': json.dumps([{'title': 'Technical Proposal', 'document_type': 'technical'}]),
                'documents': SimpleUploadedFile('technical.pdf', b'binary-data'),
            },
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(missing_lot.status_code, 400)
        self.assertIn('lot', missing_lot.json())

        submitted = self.client.post(
            reverse('public-tender-submit', args=[tender.public_slug]),
            {
                'lot': str(lot.id),
                'company_name': 'Bluewave Systems',
                'contact_email': 'hello@bluewave.test',
                'contact_phone': '+252000000',
                'documents_meta': json.dumps([{'title': 'Technical Proposal', 'document_type': 'technical'}]),
                'documents': SimpleUploadedFile('technical.pdf', b'binary-data'),
            },
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(submitted.status_code, 201)
        bid = Bid.objects.get(tender=tender)
        self.assertEqual(bid.lot, lot)

        tender.closing_at = timezone.now() - timezone.timedelta(hours=2)
        tender.opening_at = timezone.now() - timezone.timedelta(hours=1)
        tender.status = TenderStatus.EVALUATION
        tender.save(update_fields=['closing_at', 'opening_at', 'status', 'updated_at'])

        awarded = self.client.post(
            reverse('tender-award', args=[tender.id]),
            {
                'lot': lot.id,
                'winning_bid': bid.id,
                'contract_reference': 'LOT-CONTRACT-001',
                'contract_status': 'active',
                'contract_progress_percent': 25,
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(awarded.status_code, 200)
        tender.refresh_from_db()
        lot.refresh_from_db()
        bid.refresh_from_db()
        award = Award.objects.get(lot=lot)
        self.assertEqual(award.tender, tender)
        self.assertEqual(lot.status, LotStatus.AWARDED)
        self.assertEqual(bid.status, BidStatus.AWARDED)
        self.assertEqual(tender.status, TenderStatus.AWARDED)

    def test_lot_awards_create_separate_contracts_and_lock_started_contracts(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Three Lot Contract Tender',
            reference_number='LOT-CONTRACTS-001',
            sponsoring_department='IT',
            category='Technology',
            description='Separate contracts per lot',
            use_lots=True,
            closing_at=timezone.now() - timezone.timedelta(hours=2),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.EVALUATION,
        )
        lot_one = Lot.objects.create(tender=tender, lot_number='LOT-1', title='Routers')
        lot_two = Lot.objects.create(tender=tender, lot_number='LOT-2', title='Servers')
        bid_one = Bid.objects.create(
            tender=tender,
            lot=lot_one,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
        )
        alternate_bid = Bid.objects.create(
            tender=tender,
            lot=lot_one,
            company_name='Alternate Supplier',
            contact_email='alt@example.com',
            contact_phone='+252000001',
        )
        bid_two = Bid.objects.create(
            tender=tender,
            lot=lot_two,
            company_name='Second Lot Supplier',
            contact_email='lot2@example.com',
            contact_phone='+252000002',
        )

        first_award = self.client.post(
            reverse('tender-award', args=[tender.id]),
            {
                'lot': lot_one.id,
                'winning_bid': bid_one.id,
                'contract_reference': 'CTR-LOT-1',
                'contract_status': ContractStatus.ACTIVE,
                'contract_progress_percent': 20,
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(first_award.status_code, 200, first_award.content)
        tender.refresh_from_db()
        lot_one.refresh_from_db()
        lot_two.refresh_from_db()
        self.assertEqual(tender.awards.count(), 1)
        self.assertEqual(tender.status, TenderStatus.EVALUATION)
        self.assertEqual(lot_one.status, LotStatus.AWARDED)
        self.assertEqual(lot_two.status, LotStatus.OPEN)

        back_to_draft = self.client.post(
            reverse('tender-award', args=[tender.id]),
            {
                'lot': lot_one.id,
                'winning_bid': bid_one.id,
                'contract_reference': 'CTR-LOT-1',
                'contract_status': ContractStatus.DRAFT,
                'contract_progress_percent': 20,
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(back_to_draft.status_code, 400)
        self.assertIn('draft', back_to_draft.json()['detail'].lower())

        change_winner = self.client.post(
            reverse('tender-award', args=[tender.id]),
            {
                'lot': lot_one.id,
                'winning_bid': alternate_bid.id,
                'contract_reference': 'CTR-LOT-1',
                'contract_status': ContractStatus.ACTIVE,
                'contract_progress_percent': 20,
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(change_winner.status_code, 400)
        self.assertIn('winner', change_winner.json()['detail'].lower())

        second_award = self.client.post(
            reverse('tender-award', args=[tender.id]),
            {
                'lot': lot_two.id,
                'winning_bid': bid_two.id,
                'contract_reference': 'CTR-LOT-2',
                'contract_status': ContractStatus.ACTIVE,
                'contract_progress_percent': 10,
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(second_award.status_code, 200, second_award.content)
        tender.refresh_from_db()
        self.assertEqual(tender.awards.count(), 2)
        self.assertEqual(
            set(tender.awards.values_list('contract_reference', flat=True)),
            {'CTR-LOT-1', 'CTR-LOT-2'},
        )

        completed_award = Award.objects.get(lot=lot_one)
        completed_award.contract_status = ContractStatus.COMPLETED
        completed_award.contract_progress_percent = 100
        completed_award.save(update_fields=['contract_status', 'contract_progress_percent'])

        update_completed = self.client.post(
            reverse('tender-award', args=[tender.id]),
            {
                'lot': lot_one.id,
                'winning_bid': bid_one.id,
                'contract_reference': 'CTR-LOT-1-CHANGED',
                'contract_status': ContractStatus.COMPLETED,
                'contract_progress_percent': 100,
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(update_completed.status_code, 400)
        self.assertIn('locked', update_completed.json()['detail'].lower())

        milestone_on_completed = self.client.post(
            reverse('tender-milestones', args=[tender.id]),
            {
                'lot': lot_one.id,
                'title': 'Closed contract milestone',
                'due_date': timezone.now().date().isoformat(),
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(milestone_on_completed.status_code, 400)
        self.assertIn('locked', milestone_on_completed.json()['detail'].lower())

    def test_supplier_dashboard_returns_bid_specific_lot_award(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Supplier Award Match Tender',
            reference_number='SUP-AWARD-MATCH-001',
            sponsoring_department='IT',
            category='Technology',
            description='Supplier award matching',
            use_lots=True,
            closing_at=timezone.now() - timezone.timedelta(hours=2),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.AWARDED,
        )
        lot_one = Lot.objects.create(tender=tender, lot_number='LOT-1', title='Completed Lot', status=LotStatus.AWARDED)
        lot_two = Lot.objects.create(tender=tender, lot_number='LOT-2', title='Active Lot', status=LotStatus.AWARDED)
        other_bid = Bid.objects.create(
            tender=tender,
            lot=lot_one,
            company_name='Other Supplier',
            contact_email='other@example.com',
            contact_phone='+252000010',
            status=BidStatus.AWARDED,
        )
        supplier_bid = Bid.objects.create(
            tender=tender,
            lot=lot_two,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000011',
            status=BidStatus.AWARDED,
        )
        completed_award = Award.objects.create(
            tender=tender,
            lot=lot_one,
            winning_bid=other_bid,
            contract_reference='COMPLETED-LOT',
            contract_status=ContractStatus.COMPLETED,
            contract_progress_percent=100,
        )
        ContractMilestone.objects.create(award=completed_award, title='Closed', is_completed=True)
        active_award = Award.objects.create(
            tender=tender,
            lot=lot_two,
            winning_bid=supplier_bid,
            contract_reference='ACTIVE-LOT',
            contract_status=ContractStatus.ACTIVE,
            contract_progress_percent=25,
        )
        ContractMilestone.objects.create(award=active_award, title='Delivery', is_completed=False)

        dashboard = self.client.get(
            reverse('supplier-dashboard'),
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(dashboard.status_code, 200, dashboard.content)
        bid_payload = dashboard.json()['bids'][0]
        self.assertEqual(bid_payload['id'], supplier_bid.id)
        self.assertEqual(bid_payload['tender_award']['contract_reference'], 'ACTIVE-LOT')
        self.assertEqual(bid_payload['tender_award']['contract_status'], ContractStatus.ACTIVE)
        self.assertEqual(len(bid_payload['tender_award']['milestones']), 1)

        detail = self.client.get(
            reverse('bid-detail', args=[supplier_bid.id]),
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(detail.status_code, 200, detail.content)
        self.assertEqual(detail.json()['tender']['award']['contract_reference'], 'ACTIVE-LOT')
        self.assertEqual(detail.json()['tender']['award']['contract_status'], ContractStatus.ACTIVE)

    def test_staff_invite_can_assign_permission_overrides(self):
        response = self.client.post(
            reverse('admin-user-invite'),
            {
                'full_name': 'Scoped Officer',
                'email': 'scoped-officer@example.com',
                'role': UserRole.PROCUREMENT_OFFICER,
                'country_scopes': ['SO'],
                'permissions': {
                    'manage_tenders': True,
                    'award_tenders': False,
                    'manage_contracts': True,
                    'unknown_permission': True,
                },
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 201, response.content)
        user = User.objects.get(email='scoped-officer@example.com')
        self.assertEqual(user.profile.user_permissions['award_tenders'], False)
        self.assertEqual(user.profile.user_permissions['manage_contracts'], True)
        self.assertNotIn('unknown_permission', user.profile.user_permissions)
        self.assertEqual(response.json()['user']['permissions']['award_tenders'], False)

    def test_evaluation_and_award_are_blocked_before_opening_time(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Locked Until Opening',
            reference_number='LOCK-001',
            sponsoring_department='IT',
            category='Technology',
            description='Demo',
            closing_at=timezone.now() - timezone.timedelta(hours=1),
            opening_at=timezone.now() + timezone.timedelta(hours=2),
            status=TenderStatus.EVALUATION,
        )
        bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
        )
        bid.is_open_for_evaluation = True
        bid.save(update_fields=['is_open_for_evaluation'])

        evaluate = self.client.post(
            reverse('bid-evaluate', args=[bid.id]),
            {
                'compliance_score': 80,
                'technical_score': 86,
                'financial_score': 74,
                'recommendation': 'shortlisted',
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(evaluate.status_code, 400)
        self.assertIn('opening time', evaluate.json()['detail'].lower())

        award = self.client.post(
            reverse('tender-award', args=[tender.id]),
            {
                'winning_bid': bid.id,
                'contract_reference': 'LOCK-CONTRACT-1',
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(award.status_code, 400)
        self.assertIn('opening time', award.json()['detail'].lower())

    def test_supplier_clarification_is_created_and_visible_to_admin(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            title='Clarification Tender',
            reference_number='CLAR-001',
            sponsoring_department='IT',
            category='Technology',
            description='Clarification test',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )

        created = self.client.post(
            reverse('clarification-list'),
            {
                'tender': tender.id,
                'question': 'Can suppliers submit a scanned certificate?',
                'is_public': True,
            },
            content_type='application/json',
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(created.status_code, 201)

        clarification_id = created.json()['id']
        self.assertTrue(tender.clarifications.filter(id=clarification_id, user=self.supplier).exists())

        admin_list = self.client.get(
            f"{reverse('clarification-list')}?tender_id={tender.id}",
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(admin_list.status_code, 200)
        self.assertEqual(len(admin_list.json()), 1)
        self.assertEqual(admin_list.json()[0]['question'], 'Can suppliers submit a scanned certificate?')

    def test_public_transparency_endpoints_are_scoped_for_staff_but_not_suppliers(self):
        own_org = get_user_organization(self.admin, create_missing=True)
        other_admin = User.objects.create_user(
            username='other-admin@example.com',
            email='other-admin@example.com',
            password='OtherAdmin123!',
            is_staff=True,
        )
        ensure_profile(other_admin, role=UserRole.ADMIN)
        other_admin_token = Token.objects.create(user=other_admin)
        other_org = get_user_organization(other_admin, create_missing=True)

        own_tender = Tender.objects.create(
            organization=own_org,
            title='Own Public Tender',
            reference_number='PUB-OWN-001',
            sponsoring_department='IT',
            category='Technology',
            description='Own organization',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        other_tender = Tender.objects.create(
            organization=other_org,
            title='Other Public Tender',
            reference_number='PUB-OTHER-001',
            sponsoring_department='Health',
            category='Services',
            description='Other organization',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )

        own_awarded_tender = Tender.objects.create(
            organization=own_org,
            title='Own Awarded Tender',
            reference_number='AWD-OWN-001',
            sponsoring_department='IT',
            category='Technology',
            description='Own awarded',
            closing_at=timezone.now() - timezone.timedelta(days=2),
            opening_at=timezone.now() - timezone.timedelta(days=1),
            status=TenderStatus.AWARDED,
        )
        other_awarded_tender = Tender.objects.create(
            organization=other_org,
            title='Other Awarded Tender',
            reference_number='AWD-OTHER-001',
            sponsoring_department='Health',
            category='Services',
            description='Other awarded',
            closing_at=timezone.now() - timezone.timedelta(days=2),
            opening_at=timezone.now() - timezone.timedelta(days=1),
            status=TenderStatus.AWARDED,
        )
        own_bid = Bid.objects.create(
            tender=own_awarded_tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.AWARDED,
        )
        other_bid = Bid.objects.create(
            tender=other_awarded_tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.AWARDED,
        )
        Award.objects.create(tender=own_awarded_tender, winning_bid=own_bid, selected_by=self.admin)
        Award.objects.create(tender=other_awarded_tender, winning_bid=other_bid, selected_by=other_admin)

        staff_tenders = self.client.get(
            reverse('public-tender-list'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(staff_tenders.status_code, 200)
        self.assertEqual({item['reference_number'] for item in staff_tenders.json()}, {'PUB-OWN-001'})

        supplier_tenders = self.client.get(
            reverse('public-tender-list'),
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(supplier_tenders.status_code, 200)
        self.assertEqual(
            {item['reference_number'] for item in supplier_tenders.json()},
            {'PUB-OWN-001', 'PUB-OTHER-001', 'AWD-OWN-001', 'AWD-OTHER-001'},
        )

        staff_awards = self.client.get(
            reverse('public-award-list'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(staff_awards.status_code, 200)
        self.assertEqual({item['tender_reference'] for item in staff_awards.json()}, {'AWD-OWN-001'})

        supplier_awards = self.client.get(
            reverse('public-award-list'),
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(supplier_awards.status_code, 200)
        self.assertEqual(
            {item['tender_reference'] for item in supplier_awards.json()},
            {'AWD-OWN-001', 'AWD-OTHER-001'},
        )

    def test_supplier_bid_detail_includes_tender_status_and_award_workflow(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Supplier Status Tender',
            reference_number='SUP-STATUS-001',
            sponsoring_department='IT',
            category='Technology',
            description='Supplier should see tender status',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.AWARDED,
        )
        bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.AWARDED,
        )
        award = Award.objects.create(
            tender=tender,
            winning_bid=bid,
            selected_by=self.admin,
            contract_reference='SUP-CONTRACT-001',
            contract_status='active',
            contract_progress_percent=45,
        )
        award.milestones.create(title='Kickoff', due_date=timezone.now().date())

        response = self.client.get(
            reverse('bid-detail', args=[bid.id]),
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        payload = response.json()
        self.assertEqual(payload['tender']['effective_status'], TenderStatus.AWARDED)
        self.assertEqual(payload['tender']['award']['contract_reference'], 'SUP-CONTRACT-001')
        self.assertEqual(payload['tender']['award']['milestones'][0]['title'], 'Kickoff')

    def test_supplier_dashboard_includes_award_workflow_for_winning_bid(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Supplier Dashboard Award Tender',
            reference_number='SUP-DASH-001',
            sponsoring_department='IT',
            category='Technology',
            description='Supplier dashboard should show award workflow',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.AWARDED,
        )
        bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.AWARDED,
        )
        award = Award.objects.create(
            tender=tender,
            winning_bid=bid,
            selected_by=self.admin,
            contract_reference='SUP-DASH-CONTRACT-001',
            contract_status='active',
            contract_progress_percent=20,
        )
        award.milestones.create(title='Kickoff', due_date=timezone.now().date())

        response = self.client.get(
            reverse('supplier-dashboard'),
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        payload = response.json()
        bid_payload = next(item for item in payload['bids'] if item['id'] == bid.id)
        self.assertEqual(bid_payload['tender_award']['contract_reference'], 'SUP-DASH-CONTRACT-001')
        self.assertEqual(bid_payload['tender_award']['milestones'][0]['title'], 'Kickoff')

    def test_bid_evaluation_updates_bid_status(self):
        tender = Tender.objects.create(
            title='Evaluation Tender',
            reference_number='EVAL-001',
            sponsoring_department='IT',
            category='Technology',
            description='Demo',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(minutes=5),
            status=TenderStatus.EVALUATION,
        )
        bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
        )
        bid.is_open_for_evaluation = True
        bid.save(update_fields=['is_open_for_evaluation'])
        response = self.client.post(
            reverse('bid-evaluate', args=[bid.id]),
            {
                'compliance_score': 80,
                'technical_score': 86,
                'financial_score': 74,
                'recommendation': 'shortlisted',
                'notes': 'Strong technical response.',
                'evaluated_file': SimpleUploadedFile('evaluation.csv', b'col1,col2\n1,2'),
            },
            content_type=MULTIPART_CONTENT,
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.json())
        bid.refresh_from_db()
        self.assertEqual(bid.status, BidStatus.SHORTLISTED)
        self.assertTrue(BidEvaluation.objects.filter(bid=bid).exists())
        self.assertEqual(BidEvaluation.objects.get(bid=bid).recommendation, 'shortlisted')
        self.assertTrue(NotificationEvent.objects.filter(event_type='bid_evaluated', recipient=self.supplier.email).exists())
        self.assertGreaterEqual(len(mail.outbox), 1)

    def test_bid_evaluation_rejects_updates_after_initial_save(self):
        tender = Tender.objects.create(
            title='Revisable Evaluation Tender',
            reference_number='EVAL-UPDATE-001',
            sponsoring_department='IT',
            category='Technology',
            description='Status updates allowed',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(minutes=5),
            status=TenderStatus.EVALUATION,
        )
        bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.SHORTLISTED,
        )
        evaluation = BidEvaluation.objects.create(
            bid=bid,
            evaluated_by=self.admin,
            compliance_score=80,
            technical_score=80,
            financial_score=80,
            recommendation='shortlisted',
            notes='Initial evaluation',
        )
        response = self.client.post(
            reverse('bid-evaluate', args=[bid.id]),
            {
                'compliance_score': 85,
                'technical_score': 84,
                'financial_score': 83,
                'recommendation': 'rejected',
                'notes': 'Status changed after review.',
                'evaluated_file': SimpleUploadedFile('revised.csv', b'col1,col2\n3,4'),
            },
            content_type=MULTIPART_CONTENT,
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 400, response.json())
        bid.refresh_from_db()
        evaluation.refresh_from_db()
        self.assertEqual(BidEvaluation.objects.filter(bid=bid).count(), 1)
        self.assertEqual(evaluation.recommendation, 'shortlisted')
        self.assertEqual(bid.status, BidStatus.SHORTLISTED)

    def test_bid_status_can_be_updated_after_evaluation(self):
        self.admin.profile.two_factor_verified_at = timezone.now()
        self.admin.profile.save(update_fields=['two_factor_verified_at'])

        tender = Tender.objects.create(
            title='Status Update Tender',
            reference_number='STATUS-UPDATE-001',
            sponsoring_department='IT',
            category='Technology',
            description='Status update workflow',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(minutes=5),
            status=TenderStatus.EVALUATION,
        )
        bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.UNDER_REVIEW,
        )
        BidEvaluation.objects.create(
            bid=bid,
            evaluated_by=self.admin,
            compliance_score=80,
            technical_score=80,
            financial_score=80,
            recommendation='shortlisted',
            notes='Initial evaluation',
        )

        response = self.client.post(
            reverse('bid-status-update', args=[bid.id]),
            {'status': 'awarded'},
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.json())
        bid.refresh_from_db()
        self.assertEqual(bid.status, BidStatus.AWARDED)
        self.assertEqual(bid.evaluation.recommendation, 'awarded')

    def test_awarded_tender_locks_follow_up_evaluation(self):
        self.admin.profile.two_factor_verified_at = timezone.now()
        self.admin.profile.save(update_fields=['two_factor_verified_at'])

        tender = Tender.objects.create(
            organization=get_user_organization(self.admin, create_missing=True),
            created_by=self.admin,
            title='Award Lock Tender',
            reference_number='AWARD-LOCK-001',
            sponsoring_department='IT',
            category='Technology',
            description='Award should stop evaluation',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(minutes=5),
            status=TenderStatus.EVALUATION,
        )
        winning_bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.UNDER_REVIEW,
        )
        next_bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems 2',
            contact_email=self.supplier.email,
            contact_phone='+252000001',
            status=BidStatus.UNDER_REVIEW,
        )
        BidEvaluation.objects.create(
            bid=winning_bid,
            evaluated_by=self.admin,
            compliance_score=80,
            technical_score=80,
            financial_score=80,
            recommendation='shortlisted',
            notes='Winner evaluated',
        )

        award_response = self.client.post(
            reverse('tender-award', args=[tender.id]),
            {
                'winning_bid': winning_bid.id,
                'contract_reference': 'AWARD-LOCK-CONTRACT',
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(award_response.status_code, 200, award_response.content)
        tender.refresh_from_db()
        self.assertEqual(tender.status, TenderStatus.AWARDED)

        next_bid.is_open_for_evaluation = True
        next_bid.save(update_fields=['is_open_for_evaluation'])
        follow_up = self.client.post(
            reverse('bid-evaluate', args=[next_bid.id]),
            {
                'compliance_score': 70,
                'technical_score': 71,
                'financial_score': 72,
                'recommendation': 'rejected',
                'notes': 'Should not be allowed',
                'evaluated_file': SimpleUploadedFile('locked.csv', b'col1,col2\n1,2'),
            },
            content_type=MULTIPART_CONTENT,
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(follow_up.status_code, 400, follow_up.content)
        self.assertIn('evaluation is locked', follow_up.json()['detail'].lower())

    def test_final_evaluation_without_award_locks_tender_as_no_awarded(self):
        self.admin.profile.two_factor_verified_at = timezone.now()
        self.admin.profile.save(update_fields=['two_factor_verified_at'])

        tender = Tender.objects.create(
            organization=get_user_organization(self.admin, create_missing=True),
            created_by=self.admin,
            title='No Award Lock Tender',
            reference_number='NO-AWARD-001',
            sponsoring_department='IT',
            category='Technology',
            description='Final evaluation without award',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(minutes=5),
            status=TenderStatus.EVALUATION,
        )
        first_bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.UNDER_REVIEW,
        )
        second_bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems 2',
            contact_email=self.supplier.email,
            contact_phone='+252000001',
            status=BidStatus.UNDER_REVIEW,
        )

        for bid, filename in [(first_bid, 'first.csv'), (second_bid, 'second.csv')]:
            bid.is_open_for_evaluation = True
            bid.save(update_fields=['is_open_for_evaluation'])
            response = self.client.post(
                reverse('bid-evaluate', args=[bid.id]),
                {
                    'compliance_score': 70,
                    'technical_score': 71,
                    'financial_score': 72,
                    'recommendation': 'rejected',
                    'notes': f'Evaluated {bid.bid_reference}',
                    'evaluated_file': SimpleUploadedFile(filename, b'col1,col2\n1,2'),
                },
                content_type=MULTIPART_CONTENT,
                **self.auth_header(self.admin_token),
            )
            self.assertEqual(response.status_code, 200, response.content)

        tender.refresh_from_db()
        self.assertEqual(tender.status, TenderStatus.NO_AWARDED)
        self.assertIsNotNone(tender.no_award_notified_at)
        self.assertTrue(
            NotificationEvent.objects.filter(
                recipient=self.admin.email,
                channel='dashboard',
                event_type='tender_no_awarded',
            ).exists()
        )

    def test_scored_but_not_fully_rejected_tender_stays_in_evaluation(self):
        self.admin.profile.two_factor_verified_at = timezone.now()
        self.admin.profile.save(update_fields=['two_factor_verified_at'])

        tender = Tender.objects.create(
            organization=get_user_organization(self.admin, create_missing=True),
            created_by=self.admin,
            title='Still Evaluating Tender',
            reference_number='STILL-EVAL-001',
            sponsoring_department='IT',
            category='Technology',
            description='Not every bid rejected yet',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(minutes=5),
            status=TenderStatus.EVALUATION,
        )
        bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.UNDER_REVIEW,
        )
        bid.is_open_for_evaluation = True
        bid.save(update_fields=['is_open_for_evaluation'])

        response = self.client.post(
            reverse('bid-evaluate', args=[bid.id]),
            {
                'compliance_score': 70,
                'technical_score': 71,
                'financial_score': 72,
                'recommendation': 'shortlisted',
                'notes': 'Still under review',
                'evaluated_file': SimpleUploadedFile('still.csv', b'col1,col2\n1,2'),
            },
            content_type=MULTIPART_CONTENT,
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.content)

        tender.refresh_from_db()
        self.assertEqual(tender.status, TenderStatus.EVALUATION)
        self.assertIsNone(tender.no_award_notified_at)

    def test_republish_tender_clears_previous_bids_and_marks_flag(self):
        self.admin.profile.two_factor_verified_at = timezone.now()
        self.admin.profile.save(update_fields=['two_factor_verified_at'])

        tender = Tender.objects.create(
            organization=get_user_organization(self.admin, create_missing=True),
            created_by=self.admin,
            title='Republish Tender',
            reference_number='REPUB-001',
            sponsoring_department='IT',
            category='Technology',
            description='Republish cycle',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.NO_AWARDED,
            country_code='SO',
        )
        committee = CommitteeMember.objects.create(
            tender=tender,
            name='Opening Chair',
            email='chair@example.com',
            role=CommitteePermissionRole.CHAIR,
            opening_permission_status=OpeningPermissionStatus.GRANTED,
            opening_permission_at=timezone.now(),
        )
        first_bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.UNDER_REVIEW,
        )
        BidEvaluation.objects.create(
            bid=first_bid,
            evaluated_by=self.admin,
            compliance_score=80,
            technical_score=80,
            financial_score=80,
            recommendation='shortlisted',
            notes='First evaluated bid',
        )
        second_bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems 2',
            contact_email=self.supplier.email,
            contact_phone='+252000001',
            status=BidStatus.REJECTED,
        )
        BidEvaluation.objects.create(
            bid=second_bid,
            evaluated_by=self.admin,
            compliance_score=70,
            technical_score=72,
            financial_score=74,
            recommendation='rejected',
            notes='Second evaluated bid',
        )

        response = self.client.post(
            reverse('tender-republish', args=[tender.id]),
            {
                'mode': 'time',
                'closing_at': (timezone.now() + timezone.timedelta(days=4)).isoformat(),
                'opening_at': (timezone.now() + timezone.timedelta(days=5)).isoformat(),
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        tender.refresh_from_db()
        self.assertTrue(tender.is_republished)
        self.assertEqual(tender.republish_mode, 'time')
        self.assertEqual(tender.status, TenderStatus.ACTIVE)
        self.assertEqual(tender.bids.count(), 0)
        self.assertEqual(tender.awards.count(), 0)
        committee.refresh_from_db()
        self.assertEqual(committee.opening_permission_status, OpeningPermissionStatus.PENDING)
        self.assertIsNone(committee.opening_permission_at)

    def test_republish_increments_count_and_notifies_previous_suppliers(self):
        self.admin.profile.two_factor_verified_at = timezone.now()
        self.admin.profile.save(update_fields=['two_factor_verified_at'])

        tender = Tender.objects.create(
            organization=get_user_organization(self.admin, create_missing=True),
            created_by=self.admin,
            title='Republish Notify Tender',
            reference_number='REPUB-NOTIFY-001',
            sponsoring_department='IT',
            category='Technology',
            description='Republish notification cycle',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.NO_AWARDED,
            country_code='SO',
        )
        CommitteeMember.objects.create(
            tender=tender,
            name='Committee Lead',
            email='committee@example.com',
            role=CommitteePermissionRole.REVIEWER,
        )
        bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.REJECTED,
        )
        BidEvaluation.objects.create(
            bid=bid,
            evaluated_by=self.admin,
            compliance_score=70,
            technical_score=72,
            financial_score=74,
            recommendation='rejected',
            notes='Rejected before republish',
        )

        response = self.client.post(
            reverse('tender-republish', args=[tender.id]),
            {
                'mode': 'time',
                'closing_at': (timezone.now() + timezone.timedelta(days=4)).isoformat(),
                'opening_at': (timezone.now() + timezone.timedelta(days=5)).isoformat(),
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        tender.refresh_from_db()
        self.assertEqual(tender.republish_count, 1)
        self.assertTrue(
            NotificationEvent.objects.filter(
                recipient=self.supplier.email,
                event_type='tender_republished',
                channel='dashboard',
            ).exists()
        )
        self.assertTrue(
            NotificationEvent.objects.filter(
                recipient='committee@example.com',
                event_type='tender_republished',
                channel='dashboard',
            ).exists()
        )

    def test_award_blocks_changing_winner_after_contract_starts(self):
        tender = Tender.objects.create(
            organization=get_user_organization(self.admin, create_missing=True),
            created_by=self.admin,
            title='Award Lock Tender',
            reference_number='AWARD-LOCK-001',
            sponsoring_department='IT',
            category='Technology',
            description='Winner lock after contract start',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.EVALUATION,
        )
        winning_bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.SHORTLISTED,
        )
        replacement_bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems 2',
            contact_email=self.supplier.email,
            contact_phone='+252000001',
            status=BidStatus.SHORTLISTED,
        )
        Award.objects.create(
            tender=tender,
            winning_bid=winning_bid,
            selected_by=self.admin,
            contract_status=ContractStatus.ACTIVE,
            contract_reference='CONTRACT-001',
        )

        response = self.client.post(
            reverse('tender-award', args=[tender.id]),
            {
                'winning_bid': replacement_bid.id,
                'contract_status': 'active',
                'contract_reference': 'CONTRACT-002',
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn('cannot be changed', response.json()['detail'].lower())

    def test_milestone_completion_updates_contract_progress(self):
        tender = Tender.objects.create(
            organization=get_user_organization(self.admin, create_missing=True),
            created_by=self.admin,
            title='Milestone Progress Tender',
            reference_number='MILESTONE-001',
            sponsoring_department='IT',
            category='Technology',
            description='Contract progress from milestones',
            closing_at=timezone.now() - timezone.timedelta(days=1),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.AWARDED,
        )
        bid = Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
            status=BidStatus.AWARDED,
        )
        award = Award.objects.create(
            tender=tender,
            winning_bid=bid,
            selected_by=self.admin,
            contract_status=ContractStatus.ACTIVE,
            contract_reference='PROGRESS-001',
        )
        first = ContractMilestone.objects.create(award=award, title='Kickoff', due_date=timezone.now().date(), is_completed=False, notes='Start')
        ContractMilestone.objects.create(award=award, title='Delivery', due_date=timezone.now().date(), is_completed=False, notes='Finish')

        response = self.client.patch(
            reverse('tender-milestone-detail', args=[tender.id, first.id]),
            {
                'title': 'Kickoff',
                'due_date': timezone.now().date().isoformat(),
                'is_completed': True,
                'notes': 'Start complete',
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        award.refresh_from_db()
        self.assertEqual(award.contract_progress_percent, 50)
        self.assertEqual(award.contract_status, ContractStatus.IN_PROGRESS)

    def test_cancel_tender_is_blocked_after_closing_time(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Late Cancel Tender',
            reference_number='CANCEL-LATE-001',
            sponsoring_department='IT',
            category='Technology',
            description='Late cancellation guard',
            closing_at=timezone.now() - timezone.timedelta(hours=1),
            opening_at=timezone.now() + timezone.timedelta(hours=1),
            status=TenderStatus.ACTIVE,
        )
        response = self.client.post(
            reverse('tender-cancel', args=[tender.id]),
            {'confirm': True, 'reason': 'Need to stop'},
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('before the closing time', response.json()['detail'].lower())

    def test_public_tender_list_filters_supplier_kind_but_keeps_applied_workflows(self):
        organization = get_user_organization(self.admin, create_missing=True)
        individual_user = User.objects.create_user(
            username='individual@example.com',
            email='individual@example.com',
            password='Supplier123!',
        )
        ensure_profile(
            individual_user,
            role=UserRole.SUPPLIER,
            supplier_kind='individual',
            phone='+252111111',
        )
        individual_user.profile.country_scopes = ['SO']
        individual_user.profile.save(update_fields=['country_scopes'])
        individual_token = Token.objects.create(user=individual_user)

        company_tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Company Only Tender',
            reference_number='SUP-COMPANY-001',
            sponsoring_department='IT',
            category='Technology',
            description='Company suppliers only',
            applicant_type='company',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        individual_tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Individual Only Tender',
            reference_number='SUP-INDIVIDUAL-001',
            sponsoring_department='IT',
            category='Technology',
            description='Individual suppliers only',
            applicant_type='individual',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        applied_workflow_tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Applied Workflow Tender',
            reference_number='SUP-WORKFLOW-001',
            sponsoring_department='IT',
            category='Technology',
            description='Already submitted',
            applicant_type='individual',
            closing_at=timezone.now() - timezone.timedelta(days=2),
            opening_at=timezone.now() - timezone.timedelta(days=1),
            status=TenderStatus.EVALUATION,
        )
        Bid.objects.create(
            tender=applied_workflow_tender,
            supplier=individual_user,
            company_name=individual_user.get_full_name() or individual_user.username,
            contact_email=individual_user.email,
            contact_phone='+252111111',
            status=BidStatus.SUBMITTED,
        )

        company_response = self.client.get(
            reverse('public-tender-list'),
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(company_response.status_code, 200)
        self.assertEqual(
            {item['reference_number'] for item in company_response.json()},
            {company_tender.reference_number},
        )

        individual_response = self.client.get(
            reverse('public-tender-list'),
            **self.auth_header(individual_token),
        )
        self.assertEqual(individual_response.status_code, 200)
        self.assertEqual(
            {item['reference_number'] for item in individual_response.json()},
            {individual_tender.reference_number, applied_workflow_tender.reference_number},
        )

    def test_invited_staff_user_can_receive_state_scopes(self):
        response = self.client.post(
            reverse('admin-user-invite'),
            {
                'full_name': 'Scoped Officer',
                'email': 'scoped-officer@example.com',
                'role': 'procurement_officer',
                'country_scopes': ['SO'],
                'state_scopes': ['Banadir', 'Hirshabelle'],
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 201, response.content)
        invited = User.objects.get(email='scoped-officer@example.com')
        self.assertEqual(invited.profile.state_scopes, ['Banadir', 'Hirshabelle'])

    def test_committee_member_does_not_list_assigned_draft_tender(self):
        organization = get_user_organization(self.admin, create_missing=True)
        committee_user = User.objects.create_user(
            username='draft-committee@example.com',
            email='draft-committee@example.com',
            password='Committee123!',
            is_staff=True,
        )
        committee_profile = ensure_profile(committee_user, role=UserRole.COMMITTEE_MEMBER)
        committee_profile.organization = organization
        committee_profile.country_scopes = ['SO']
        committee_profile.save(update_fields=['organization', 'country_scopes'])
        committee_token = Token.objects.create(user=committee_user)

        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Hidden Draft Committee Tender',
            reference_number='DRAFT-HIDE-001',
            sponsoring_department='IT',
            category='Technology',
            description='Committee should not see this yet',
            closing_at=timezone.now() + timezone.timedelta(days=3),
            opening_at=timezone.now() + timezone.timedelta(days=4),
            status=TenderStatus.DRAFT,
        )
        tender.committee_members.create(
            user=committee_user,
            name='Draft Committee',
            email=committee_user.email,
            role='reviewer',
        )

        response = self.client.get(
            reverse('tender-list-create'),
            **self.auth_header(committee_token),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_dashboard_overview_requires_admin(self):
        Tender.objects.create(
            title='Open Tender',
            reference_number='OPEN-001',
            sponsoring_department='Infrastructure',
            category='Works',
            description='Demo',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        denied = self.client.get(reverse('dashboard-overview'))
        self.assertEqual(denied.status_code, 401)
        allowed = self.client.get(reverse('dashboard-overview'), **self.auth_header(self.admin_token))
        self.assertEqual(allowed.status_code, 200)
        self.assertIn('stats', allowed.json())

    def test_register_supplier_saves_country_code(self):
        response = self.client.post(
            reverse('auth-register'),
            {
                'full_name': 'Hodan Supplier',
                'company_name': 'Savannah Works',
                'phone': '+252611111111',
                'email': 'hodan@example.com',
                'password': 'Supplier123!',
                'country_code': 'KE',
            },
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 201)
        registered = User.objects.get(email='hodan@example.com')
        self.assertEqual(registered.profile.country_scopes, ['KE'])
        self.assertEqual(response.json()['user']['country_code'], 'KE')

    def test_register_supplier_saves_multi_level_scopes(self):
        response = self.client.post(
            reverse('auth-register'),
            {
                'full_name': 'Amina Supplier',
                'company_name': 'Amina Works',
                'phone': '+252622222222',
                'email': 'amina@example.com',
                'password': 'Supplier123!',
                'supplier_kind': 'company',
                'application_levels': ['international', 'country', 'state', 'city'],
                'country_scopes': ['SO', 'KE'],
                'state_scopes': ['Banadir', 'Nairobi'],
                'city_scopes': ['Mogadishu', 'Nairobi'],
            },
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 201, response.content)
        registered = User.objects.get(email='amina@example.com')
        self.assertEqual(registered.profile.application_levels, ['international', 'country', 'state', 'city'])
        self.assertEqual(registered.profile.country_scopes, ['SO', 'KE'])
        self.assertEqual(registered.profile.state_scopes, ['Banadir', 'Nairobi'])
        self.assertEqual(registered.profile.city_scopes, ['Mogadishu', 'Nairobi'])
        self.assertEqual(response.json()['user']['application_levels'], ['international', 'country', 'state', 'city'])

    def test_register_supplier_saves_individual_supplier_kind(self):
        response = self.client.post(
            reverse('auth-register'),
            json.dumps({
                'full_name': 'Asha Ali',
                'phone': '+252633333333',
                'email': 'asha@example.com',
                'password': 'Supplier123!',
                'supplier_kind': 'individual',
                'application_levels': ['country'],
                'country_scopes': ['SO'],
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 201, response.content)
        registered = User.objects.get(email='asha@example.com')
        self.assertEqual(registered.profile.supplier_kind, SupplierKind.INDIVIDUAL)
        self.assertEqual(registered.profile.company_name, '')
        self.assertEqual(response.json()['user']['supplier_kind'], 'individual')

    def test_public_tender_list_respects_supplier_scope_levels(self):
        organization = get_user_organization(self.admin, create_missing=True)
        scoped_supplier = User.objects.create_user(
            username='scoped-supplier@example.com',
            email='scoped-supplier@example.com',
            password='Supplier123!',
        )
        profile = ensure_profile(
            scoped_supplier,
            role=UserRole.SUPPLIER,
            supplier_kind='company',
            phone='+252333333',
        )
        profile.application_levels = ['state', 'city']
        profile.country_scopes = ['SO']
        profile.state_scopes = ['Banadir']
        profile.city_scopes = ['Mogadishu']
        profile.save(update_fields=['application_levels', 'country_scopes', 'state_scopes', 'city_scopes'])
        scoped_token = Token.objects.create(user=scoped_supplier)

        state_match = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Banadir State Tender',
            reference_number='SUP-STATE-001',
            sponsoring_department='IT',
            category='Technology',
            description='State scoped supplier tender',
            country_code='SO',
            application_levels=['state'],
            scope_states=['Banadir'],
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        city_match = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Mogadishu City Tender',
            reference_number='SUP-CITY-001',
            sponsoring_department='IT',
            category='Technology',
            description='City scoped supplier tender',
            country_code='SO',
            application_levels=['city'],
            scope_cities=['Mogadishu'],
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        no_match = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Hargeisa City Tender',
            reference_number='SUP-CITY-002',
            sponsoring_department='IT',
            category='Technology',
            description='Different city',
            country_code='SO',
            application_levels=['city'],
            scope_cities=['Hargeisa'],
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )

        response = self.client.get(
            reverse('public-tender-list'),
            **self.auth_header(scoped_token),
        )
        self.assertEqual(response.status_code, 200)
        references = {item['reference_number'] for item in response.json()}
        self.assertIn(state_match.reference_number, references)
        self.assertIn(city_match.reference_number, references)
        self.assertNotIn(no_match.reference_number, references)

    def test_public_tender_bid_submit_blocks_duplicate_application(self):
        tender = Tender.objects.create(
            title='Duplicate Block Tender',
            reference_number='DUP-001',
            sponsoring_department='IT',
            category='Technology',
            description='Duplicate submission guard',
            country_code='SO',
            applicant_type='company',
            application_levels=['country'],
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        first = self.client.post(
            reverse('public-tender-submit', args=[tender.public_slug]),
            {
                'company_name': 'Bluewave Systems',
                'contact_email': self.supplier.email,
                'contact_phone': '+252000000',
                'documents_meta': [],
            },
            content_type='application/json',
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(first.status_code, 201, first.content)

        second = self.client.post(
            reverse('public-tender-submit', args=[tender.public_slug]),
            {
                'company_name': 'Bluewave Systems',
                'contact_email': self.supplier.email,
                'contact_phone': '+252000000',
                'documents_meta': [],
            },
            content_type='application/json',
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(second.status_code, 400, second.content)
        self.assertIn('already applied', second.json()['detail'])

    def test_open_next_bid_ignores_members_without_opening_permission(self):
        self.admin.profile.two_factor_verified_at = timezone.now()
        self.admin.profile.save(update_fields=['two_factor_verified_at'])

        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Opening Permission Tender',
            reference_number='OPEN-PERM-001',
            sponsoring_department='IT',
            category='Technology',
            description='Opening permission workflow',
            closing_at=timezone.now() - timezone.timedelta(hours=2),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.ACTIVE,
        )
        reviewer = tender.committee_members.create(
            name='Reviewer One',
            email='reviewer@example.com',
            role=CommitteePermissionRole.REVIEWER,
            opening_permission_status=OpeningPermissionStatus.PENDING,
        )
        chair = tender.committee_members.create(
            name='Chair One',
            email='chair@example.com',
            role=CommitteePermissionRole.CHAIR,
            opening_permission_status=OpeningPermissionStatus.GRANTED,
        )
        Bid.objects.create(
            tender=tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
        )

        response = self.client.post(
            reverse('tender-open-next-bid', args=[tender.id]),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        reviewer.refresh_from_db()
        chair.refresh_from_db()
        self.assertEqual(reviewer.opening_permission_status, OpeningPermissionStatus.PENDING)
        self.assertEqual(chair.opening_permission_status, OpeningPermissionStatus.GRANTED)

    def test_audit_log_list_supports_filters_and_pagination(self):
        first = AuditLog.objects.create(
            user=self.admin,
            action='created_tender',
            object_type='tender',
            object_id='101',
            metadata={'reference_number': 'T-101'},
        )
        AuditLog.objects.create(
            user=self.admin,
            action='viewed_dashboard',
            object_type='dashboard',
            object_id='overview',
        )

        response = self.client.get(
            reverse('audit-logs'),
            {
                'action': 'created_tender',
                'object_type': 'tender',
                'page': 1,
                'page_size': 1,
            },
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['count'], 1)
        self.assertEqual(payload['page'], 1)
        self.assertEqual(payload['page_size'], 5)
        self.assertEqual(payload['results'][0]['id'], first.id)

    def test_procurement_officer_can_view_but_not_update_shared_organization(self):
        organization = get_user_organization(self.admin, create_missing=True)
        procurement = User.objects.create_user(
            username='officer@example.com',
            email='officer@example.com',
            password='Officer123!',
            is_staff=True,
        )
        profile = ensure_profile(procurement, role=UserRole.PROCUREMENT_OFFICER)
        profile.organization = organization
        profile.country_scopes = ['SO']
        profile.save(update_fields=['organization', 'country_scopes'])
        procurement_token = Token.objects.create(user=procurement)

        response = self.client.get(
            reverse('organization-settings'),
            **self.auth_header(procurement_token),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['id'], organization.id)

        update = self.client.patch(
            reverse('organization-settings'),
            {
                'name': 'Updated Officer Organization',
                'country_code': 'KE',
                'timezone_name': 'Africa/Nairobi',
            },
            content_type='application/json',
            **self.auth_header(procurement_token),
        )
        self.assertEqual(update.status_code, 403)
        organization.refresh_from_db()
        self.assertNotEqual(organization.name, 'Updated Officer Organization')

        admin_update = self.client.patch(
            reverse('organization-settings'),
            {
                'name': 'Updated Admin Organization',
                'country_code': 'KE',
                'timezone_name': 'Africa/Nairobi',
            },
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(admin_update.status_code, 200)
        organization.refresh_from_db()
        self.assertEqual(organization.name, 'Updated Admin Organization')
        self.assertEqual(organization.country_code, 'KE')

    def test_organization_settings_exposes_all_permission_catalog_entries(self):
        response = self.client.get(
            reverse('organization-settings'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        catalog = payload['permission_catalog']

        staff_permissions = {item['key'] for item in catalog['staff_permissions']}
        committee_permissions = {item['key'] for item in catalog['committee_permissions']}

        self.assertTrue({'manage_tenders', 'republish_tenders', 'manage_organization', 'award_tenders', 'manage_contracts', 'manage_milestones'}.issubset(staff_permissions))
        self.assertTrue({'respond_assignment', 'grant_opening_permission', 'open_bids', 'award_tenders', 'manage_contracts', 'manage_milestones'}.issubset(committee_permissions))
        self.assertEqual(catalog['staff_roles'], ['super_admin', 'admin', 'source_leader', 'procurement_officer', 'committee_member'])
        self.assertEqual(catalog['committee_roles'], ['chair', 'reviewer', 'evaluator', 'observer'])

    def test_source_leader_has_award_contract_and_milestone_permissions(self):
        source_leader = User.objects.create_user(
            username='source-leader@example.com',
            email='source-leader@example.com',
            password='Source123!',
            is_staff=True,
        )
        profile = ensure_profile(source_leader, role=UserRole.SOURCE_LEADER)
        profile.organization = get_user_organization(self.admin, create_missing=True)
        profile.save(update_fields=['organization'])

        permissions = get_role_permissions(source_leader)
        self.assertTrue(permissions['award_tenders'])
        self.assertTrue(permissions['manage_contracts'])
        self.assertTrue(permissions['manage_milestones'])

    def test_dashboard_and_notifications_are_scoped_to_current_organization(self):
        own_org = get_user_organization(self.admin, create_missing=True)
        own_tender = Tender.objects.create(
            organization=own_org,
            title='Own Organization Tender',
            reference_number='OWN-001',
            sponsoring_department='IT',
            category='Technology',
            description='Scoped',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )

        other_admin = User.objects.create_user(
            username='other-admin@example.com',
            email='other-admin@example.com',
            password='Admin123!',
            is_staff=True,
        )
        ensure_profile(other_admin, role=UserRole.ADMIN)
        other_org = get_user_organization(other_admin, create_missing=True)
        other_tender = Tender.objects.create(
            organization=other_org,
            title='Other Organization Tender',
            reference_number='OTHER-001',
            sponsoring_department='Infrastructure',
            category='Works',
            description='Scoped',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        Bid.objects.create(
            tender=other_tender,
            supplier=self.supplier,
            company_name='Bluewave Systems',
            contact_email=self.supplier.email,
            contact_phone='+252000000',
        )
        NotificationEvent.objects.create(
            recipient='other-admin@example.com',
            event_type='tender_published',
            message='Other org only',
            payload={'organization_id': other_org.id, 'tender_id': other_tender.id},
        )
        NotificationEvent.objects.create(
            recipient=self.admin.email,
            event_type='tender_published',
            message='Own org only',
            payload={'organization_id': own_org.id, 'tender_id': own_tender.id},
        )

        dashboard = self.client.get(
            reverse('dashboard-overview'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(dashboard.status_code, 200)
        dashboard_messages = [item['message'] for item in dashboard.json()['notifications']]
        self.assertFalse(any('OTHER-001' in message for message in dashboard_messages))

        notifications = self.client.get(
            reverse('notifications'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(notifications.status_code, 200)
        notification_messages = [item['message'] for item in notifications.json()]
        self.assertIn('Own org only', notification_messages)
        self.assertNotIn('Other org only', notification_messages)

    def test_draft_tender_patch_can_replace_lots_documents_and_scope_fields(self):
        organization = get_user_organization(self.admin, create_missing=True)
        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Editable Draft Tender',
            reference_number='DRAFT-EDIT-001',
            sponsoring_department='IT',
            category='Technology',
            description='Draft tender',
            scope_states=['Banadir'],
            scope_cities=['Mogadishu'],
            closing_at=timezone.now() + timezone.timedelta(days=3),
            opening_at=timezone.now() + timezone.timedelta(days=4),
            status=TenderStatus.DRAFT,
        )
        Lot.objects.create(
            tender=tender,
            lot_number='LOT-OLD',
            title='Old Lot',
            description='Old draft lot',
        )
        existing_document = tender.documents.create(
            label='Old Document',
            document_kind='terms',
            file=SimpleUploadedFile('old-doc.txt', b'old document'),
        )

        body = encode_multipart(
            BOUNDARY,
            {
                'title': 'Updated Draft Tender',
                'use_lots': 'true',
                'scope_states': json.dumps(['Banadir', 'Hirshabelle']),
                'scope_cities': json.dumps(['Mogadishu', 'Jowhar']),
                'lots': json.dumps([
                    {
                        'lot_number': 'LOT-NEW',
                        'title': 'Replacement Lot',
                        'description': 'Updated lot',
                    },
                ]),
                'delete_document_ids': json.dumps([existing_document.id]),
                'documents_meta': json.dumps([
                    {
                        'label': 'Replacement Document',
                        'document_kind': 'reference',
                    },
                ]),
                'documents': SimpleUploadedFile('replacement.txt', b'new document'),
            },
        )
        response = self.client.generic(
            'PATCH',
            reverse('tender-update', args=[tender.id]),
            body,
            content_type=MULTIPART_CONTENT,
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        tender.refresh_from_db()
        self.assertEqual(tender.title, 'Updated Draft Tender')
        self.assertEqual(tender.scope_states, ['Banadir', 'Hirshabelle'])
        self.assertEqual(tender.scope_cities, ['Mogadishu', 'Jowhar'])
        self.assertEqual(list(tender.lots.values_list('lot_number', flat=True)), ['LOT-NEW'])
        self.assertEqual(tender.documents.count(), 1)
        self.assertEqual(tender.documents.first().label, 'Replacement Document')

    def test_notifications_stay_unread_until_marked_read(self):
        organization = get_user_organization(self.admin, create_missing=True)
        notification = NotificationEvent.objects.create(
            recipient=self.admin.email,
            event_type='tender_published',
            message='Unread dashboard notification',
            payload={'organization_id': organization.id},
        )

        listed = self.client.get(
            reverse('notifications'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(listed.status_code, 200)
        payload = listed.json()
        self.assertEqual(len(payload), 1)
        self.assertFalse(payload[0]['is_read'])

        marked = self.client.post(
            reverse('notifications'),
            {'id': notification.id},
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(marked.status_code, 200)
        notification.refresh_from_db()
        self.assertTrue(notification.is_read)
        self.assertIsNotNone(notification.read_at)
        self.assertEqual(marked.json()['unread_count'], 0)

    def test_dashboard_evaluation_queue_ignores_future_opening_dates(self):
        organization = get_user_organization(self.admin, create_missing=True)
        Tender.objects.create(
            organization=organization,
            title='Future Opening Tender',
            reference_number='EVAL-FUTURE-001',
            sponsoring_department='IT',
            category='Technology',
            description='Not ready yet',
            closing_at=timezone.now() - timezone.timedelta(hours=2),
            opening_at=timezone.now() + timezone.timedelta(hours=2),
            status=TenderStatus.ACTIVE,
        )
        Tender.objects.create(
            organization=organization,
            title='Ready Evaluation Tender',
            reference_number='EVAL-READY-001',
            sponsoring_department='IT',
            category='Technology',
            description='Ready for evaluation',
            closing_at=timezone.now() - timezone.timedelta(hours=3),
            opening_at=timezone.now() - timezone.timedelta(hours=1),
            status=TenderStatus.ACTIVE,
        )

        response = self.client.get(
            reverse('dashboard-overview'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['stats']['pending_review'], 1)

    def test_delegated_member_rejection_returns_assignment_to_original_member(self):
        organization = get_user_organization(self.admin, create_missing=True)
        original_member = User.objects.create_user(
            username='committee-original@example.com',
            email='committee-original@example.com',
            password='Committee123!',
            is_staff=True,
        )
        ensure_profile(original_member, role=UserRole.COMMITTEE_MEMBER)
        original_token = Token.objects.create(user=original_member)

        delegated_member = User.objects.create_user(
            username='committee-delegate@example.com',
            email='committee-delegate@example.com',
            password='Committee123!',
            is_staff=True,
        )
        ensure_profile(delegated_member, role=UserRole.COMMITTEE_MEMBER)
        delegated_token = Token.objects.create(user=delegated_member)

        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Delegation Return Tender',
            reference_number='DELEGATE-RETURN-001',
            sponsoring_department='IT',
            category='Technology',
            description='Delegation flow',
            closing_at=timezone.now() + timezone.timedelta(days=3),
            opening_at=timezone.now() + timezone.timedelta(days=4),
            status=TenderStatus.REVIEW,
        )
        original_assignment = tender.committee_members.create(
            user=original_member,
            name='Original Member',
            email=original_member.email,
            role='reviewer',
        )
        delegated_assignment = tender.committee_members.create(
            user=delegated_member,
            name='Delegated Member',
            email=delegated_member.email,
            role='reviewer',
            delegated_from=original_assignment,
        )

        response = self.client.post(
            reverse('tender-committee-respond', args=[tender.id]),
            {'action': 'reject', 'reason': 'I cannot take this review.'},
            content_type='application/json',
            **self.auth_header(delegated_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        original_assignment.refresh_from_db()
        self.assertEqual(original_assignment.decision_status, CommitteeDecisionStatus.PENDING)
        self.assertFalse(tender.committee_members.filter(id=delegated_assignment.id).exists())
        self.assertTrue(
            NotificationEvent.objects.filter(
                recipient=original_member.email,
                channel='dashboard',
                event_type='delegation_rejected',
            ).exists()
        )

    def test_delegated_member_acceptance_removes_original_assignment(self):
        organization = get_user_organization(self.admin, create_missing=True)
        original_member = User.objects.create_user(
            username='committee-owner@example.com',
            email='committee-owner@example.com',
            password='Committee123!',
            is_staff=True,
        )
        ensure_profile(original_member, role=UserRole.COMMITTEE_MEMBER)

        delegated_member = User.objects.create_user(
            username='committee-accept@example.com',
            email='committee-accept@example.com',
            password='Committee123!',
            is_staff=True,
        )
        ensure_profile(delegated_member, role=UserRole.COMMITTEE_MEMBER)
        delegated_token = Token.objects.create(user=delegated_member)

        tender = Tender.objects.create(
            organization=organization,
            created_by=self.admin,
            title='Delegation Accept Tender',
            reference_number='DELEGATE-ACCEPT-001',
            sponsoring_department='IT',
            category='Technology',
            description='Delegation accept flow',
            closing_at=timezone.now() + timezone.timedelta(days=3),
            opening_at=timezone.now() + timezone.timedelta(days=4),
            status=TenderStatus.REVIEW,
        )
        original_assignment = tender.committee_members.create(
            user=original_member,
            name='Original Member',
            email=original_member.email,
            role='reviewer',
        )
        delegated_assignment = tender.committee_members.create(
            user=delegated_member,
            name='Delegated Member',
            email=delegated_member.email,
            role='reviewer',
            delegated_from=original_assignment,
        )

        response = self.client.post(
            reverse('tender-committee-respond', args=[tender.id]),
            {'action': 'accept'},
            content_type='application/json',
            **self.auth_header(delegated_token),
        )
        self.assertEqual(response.status_code, 200, response.content)
        delegated_assignment.refresh_from_db()
        self.assertEqual(delegated_assignment.decision_status, CommitteeDecisionStatus.ACCEPTED)
        self.assertFalse(tender.committee_members.filter(id=original_assignment.id).exists())

    def test_admin_can_view_other_tenders_but_cannot_mutate_them(self):
        organization = get_user_organization(self.admin, create_missing=True)
        creator = User.objects.create_user(
            username='creator@example.com',
            email='creator@example.com',
            password='Creator123!',
            is_staff=True,
        )
        creator_profile = ensure_profile(creator, role=UserRole.PROCUREMENT_OFFICER)
        creator_profile.organization = organization
        creator_profile.save(update_fields=['organization'])
        creator_token = Token.objects.create(user=creator)

        tender = Tender.objects.create(
            organization=organization,
            created_by=creator,
            title='Shared Organization Tender',
            reference_number='ORG-SHARED-001',
            sponsoring_department='IT',
            category='Technology',
            description='Shared view',
            closing_at=timezone.now() + timezone.timedelta(days=3),
            opening_at=timezone.now() + timezone.timedelta(days=4),
            status=TenderStatus.DRAFT,
        )

        listing = self.client.get(
            reverse('tender-list-create'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(listing.status_code, 200)
        self.assertTrue(any(item['id'] == tender.id for item in listing.json()))

        detail = self.client.get(
            reverse('tender-statistics', args=[tender.id]),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(detail.status_code, 200)

        patch = self.client.patch(
            reverse('tender-update', args=[tender.id]),
            {'title': 'Admin should not change this'},
            content_type='application/json',
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(patch.status_code, 403)

        creator_patch = self.client.patch(
            reverse('tender-update', args=[tender.id]),
            {'title': 'Creator can change this'},
            content_type='application/json',
            **self.auth_header(creator_token),
        )
        self.assertEqual(creator_patch.status_code, 200)

    def test_notification_list_shows_only_recipient_copy_for_committee_member(self):
        organization = get_user_organization(self.admin, create_missing=True)
        committee_user = User.objects.create_user(
            username='committee-visible@example.com',
            email='committee-visible@example.com',
            password='Committee123!',
            is_staff=True,
        )
        committee_profile = ensure_profile(committee_user, role=UserRole.COMMITTEE_MEMBER)
        committee_profile.organization = organization
        committee_profile.save(update_fields=['organization'])
        committee_token = Token.objects.create(user=committee_user)

        other_user = User.objects.create_user(
            username='committee-other@example.com',
            email='committee-other@example.com',
            password='Committee123!',
            is_staff=True,
        )
        other_profile = ensure_profile(other_user, role=UserRole.COMMITTEE_MEMBER)
        other_profile.organization = organization
        other_profile.save(update_fields=['organization'])

        NotificationEvent.objects.create(
            recipient=committee_user.email,
            event_type='committee_delegated',
            channel='dashboard',
            message='Your tender assignment',
            payload={'organization_id': organization.id},
        )
        NotificationEvent.objects.create(
            recipient=other_user.email,
            event_type='committee_delegated',
            channel='dashboard',
            message='Another user assignment',
            payload={'organization_id': organization.id},
        )

        response = self.client.get(
            reverse('notifications'),
            **self.auth_header(committee_token),
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(len(payload), 1)
        self.assertEqual(payload[0]['recipient'], committee_user.email)

    def test_complaints_and_audit_logs_are_scoped_to_current_organization(self):
        own_org = get_user_organization(self.admin, create_missing=True)
        own_tender = Tender.objects.create(
            organization=own_org,
            title='Own Complaint Tender',
            reference_number='COMP-OWN-001',
            sponsoring_department='IT',
            category='Technology',
            description='Own complaint',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )
        other_admin = User.objects.create_user(
            username='complaint-admin@example.com',
            email='complaint-admin@example.com',
            password='Admin123!',
            is_staff=True,
        )
        ensure_profile(other_admin, role=UserRole.ADMIN)
        other_org = get_user_organization(other_admin, create_missing=True)
        other_tender = Tender.objects.create(
            organization=other_org,
            title='Other Complaint Tender',
            reference_number='COMP-OTHER-001',
            sponsoring_department='Works',
            category='Infrastructure',
            description='Other complaint',
            closing_at=timezone.now() + timezone.timedelta(days=2),
            opening_at=timezone.now() + timezone.timedelta(days=3),
            status=TenderStatus.ACTIVE,
        )

        own_complaint = self.client.post(
            reverse('complaint-list-create'),
            {
                'tender': own_tender.id,
                'summary': 'Own org complaint',
                'details': 'Complaint for own organization.',
            },
            content_type='application/json',
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(own_complaint.status_code, 201)

        other_complaint = self.client.post(
            reverse('complaint-list-create'),
            {
                'tender': other_tender.id,
                'summary': 'Other org complaint',
                'details': 'Complaint for other organization.',
            },
            content_type='application/json',
            **self.auth_header(self.supplier_token),
        )
        self.assertEqual(other_complaint.status_code, 201)

        complaints = self.client.get(
            reverse('complaint-list-create'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(complaints.status_code, 200)
        complaint_summaries = [item['summary'] for item in complaints.json()]
        self.assertIn('Own org complaint', complaint_summaries)
        self.assertNotIn('Other org complaint', complaint_summaries)

        logs = self.client.get(
            reverse('audit-logs'),
            **self.auth_header(self.admin_token),
        )
        self.assertEqual(logs.status_code, 200)
        log_summaries = [item['metadata'].get('organization_id') for item in logs.json()['results']]
        self.assertTrue(all(org_id == own_org.id for org_id in log_summaries if org_id is not None))
