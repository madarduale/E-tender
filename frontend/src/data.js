export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview' },
  { id: 'tenders', label: 'Tender Ops' },
  { id: 'evaluation', label: 'Evaluation' },
  { id: 'awards', label: 'Awards & Milestones' },
  { id: 'insights', label: 'AI Insights' },
  { id: 'clarifications', label: 'Clarifications', className: 'clarification' },
  { id: 'complaints', label: 'Complaints' },
  { id: 'operations', label: 'System Ops' },
];

export const TENDER_DOCUMENT_TYPES = [
  { value: 'specification', label: 'Tender Specification' },
  { value: 'terms', label: 'Terms & Conditions' },
  { value: 'addendum', label: 'Addendum' },
  { value: 'reference', label: 'Reference Material' },
];

export const BID_REQUIREMENTS = [
  {
    id: 'certification',
    title: 'Certification Upload',
    description:
      'Provide valid copies of business license, tax clearance, and relevant ISO certifications. Combined file under 50MB.',
    required: true,
  },
  {
    id: 'cv',
    title: 'CV Upload',
    description: 'Upload CVs for key personnel and the project lead. One combined PDF or ZIP.',
    required: true,
  },
  {
    id: 'financial',
    title: 'Financial Proposal Upload',
    description: 'Upload the signed and sealed pricing schedule. Must be a single PDF or XLSX.',
    required: true,
  },
  {
    id: 'technical',
    title: 'Technical Proposal Upload',
    description: 'Upload your detailed methodology and implementation plan. Max 100MB.',
    required: true,
  },
  {
    id: 'support',
    title: 'Other Support Documents',
    description: 'Any additional documents that support your bid.',
    required: false,
  },
];

export const STATUS_META = {
  active: { label: 'Active', tone: 'success' },
  evaluation: { label: 'Evaluation Prep', tone: 'warning' },
  cancelled: { label: 'Closed', tone: 'danger' },
  expired: { label: 'Expired', tone: 'danger' },
  draft: { label: 'Draft', tone: 'muted' },
};
