# E-Tender Management System

Full-stack tender management MVP built from the interface design in `E-tender Form interface format.pdf` using Django and React.

## Governance and compliance enhancements

- Full audit trail for auth, tender lifecycle, bid access, evaluations, awards, transparency views, and analytics access
- Tender version history with JSON snapshots and computed change fields for transparency
- Public transparency portal endpoints for open tenders, downloadable documents, and awarded vendors
- Workflow approvals: draft -> pending approval -> approved -> published -> awarded
- Complaint and appeal resolution logs

## Security and integrity enhancements

- Role-based access control with roles: super admin, procurement officer, committee member, admin, supplier
- Privileged-action two-factor enforcement with challenge/request/verify endpoints
- Bid sealing before opening time (access blocked for privileged viewers until opening)
- File integrity controls for tender and bid documents:
	- Max file-size validation
	- Virus scan status tracking
	- Digital signature flags

## Evaluation and award enhancements

- Configurable weighted criteria per tender (default: Price 40, Technical 40, Experience 20)
- Criterion-level committee scoring with comments
- Automatic weighted score recomputation and evaluation upsert
- Award selection and contract management metadata
- Contract milestone tracking API

## AI and automation enhancements

- AI insight registry for bid comparison, document checks, and risk signals
- Automatic AI insight generation endpoint with duplicate-bid and missing-document detection
- Notification event ledger with channel/status/scheduling metadata
- Scheduled reminder generation at 24h and 2h before tender close
- Notification dispatcher management command for due events

## Included flows

- Tender creation with committee assignment and tender-document uploads
- Draft save and publish actions with generated public supplier links
- Submit-for-approval and approval gate before publish
- Supplier bid submission portal with required proposal upload slots
- Token-based authentication with admin and supplier roles
- Two-factor verification flow for privileged users
- Supplier self-registration and supplier dashboard
- Submission confirmation screen with generated bid reference
- Submitted tenders monitoring view with live bid registry drawer
- Real evaluation workflow with scoring, recommendations, and bid outcome statuses
- Email/SMS/dashboard notification events with scheduling support
- Evaluation, cancelled, expired, and complaint tracking sections
- Public transparency listings for tenders and awards
- Seeded demo data for walkthroughs

## Tech stack

- Backend: Django, Django REST Framework, SQLite
- Frontend: React, Vite, React Router, Lucide icons

## Run locally

### Backend

```powershell
cd backend
..\.venv\Scripts\python manage.py migrate
..\.venv\Scripts\python manage.py seed_demo
..\.venv\Scripts\python manage.py dispatch_notifications
..\.venv\Scripts\python manage.py runserver
```

Use `http://127.0.0.1:8000/admin/` for Django admin.

Demo credentials after seeding:

- Admin: `admin@etender.local` / `Admin123!`
- Supplier: `supplier.one@etender.local` / `Supplier123!`

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

Frontend expects the Django API at `http://127.0.0.1:8000`. Override with `VITE_API_BASE_URL` if needed.

## Verification

- `backend`: `..\.venv\Scripts\python manage.py test`
- `backend`: `..\.venv\Scripts\python manage.py check`
- `frontend`: `npm run build`

## Key API endpoints

- Auth:
	- `POST /api/auth/login/`
	- `POST /api/auth/register/`
	- `POST /api/auth/2fa/request/`
	- `POST /api/auth/2fa/verify/`
- Tenders and workflow:
	- `POST /api/tenders/`
	- `PATCH /api/tenders/{id}/`
	- `POST /api/tenders/{id}/submit-approval/`
	- `POST /api/tenders/{id}/approve/`
	- `POST /api/tenders/{id}/publish/`
	- `GET /api/tenders/{id}/versions/`
- Evaluation and award:
	- `GET|POST /api/tenders/{id}/criteria/`
	- `POST /api/bids/{id}/evaluate/`
	- `POST /api/bids/{bid_id}/criteria/{criterion_id}/score/`
	- `POST /api/tenders/{id}/award/`
	- `GET|POST /api/tenders/{id}/milestones/`
- Transparency:
	- `GET /api/tenders/public/`
	- `GET /api/tenders/public/{slug}/`
	- `POST /api/tenders/public/{slug}/submit/`
	- `GET /api/awards/public/`
- Governance and analytics:
	- `GET /api/audit-logs/`
	- `GET /api/notifications/`
	- `GET /api/supplier/performance/`
	- `GET|POST /api/tenders/{id}/ai-insights/`
	- `POST /api/tenders/{id}/ai-insights/generate/`
