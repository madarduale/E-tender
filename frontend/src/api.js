const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000';
const TOKEN_KEY = 'etender_auth_token';

function getStoredToken() {
  return window.localStorage.getItem(TOKEN_KEY);
}

function formatApiErrorPayload(payload) {
  if (!payload) {
    return 'Request failed.';
  }

  if (typeof payload === 'string') {
    return payload;
  }

  if (Array.isArray(payload)) {
    return payload.map((item) => formatApiErrorPayload(item)).join(' ');
  }

  if (typeof payload === 'object') {
    if (payload.detail) {
      return formatApiErrorPayload(payload.detail);
    }

    return Object.entries(payload)
      .map(([field, value]) => {
        const message = formatApiErrorPayload(value);
        return field === 'non_field_errors' ? message : `${field}: ${message}`;
      })
      .join(' ');
  }

  return String(payload);
}

export function setStoredToken(token) {
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
    return;
  }
  window.localStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = getStoredToken();

  if (token) {
    headers.set('Authorization', `Token ${token}`);
  }

  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let message = 'Request failed.';
    try {
      const payload = await response.json();
      message = formatApiErrorPayload(payload);
    } catch {
      message = response.statusText || message;
    }

    if (response.status === 401 && token) {
      setStoredToken(null);
    }

    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

export function getJson(path) {
  return request(path);
}

function buildQueryString(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') {
      return;
    }
    search.set(key, String(value));
  });
  const query = search.toString();
  return query ? `?${query}` : '';
}

export function postJson(path, body) {
  return request(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function postForm(path, formData) {
  return request(path, {
    method: 'POST',
    body: formData,
  });
}

export async function loginUser(payload) {
  const response = await postJson('/api/auth/login/', payload);
  setStoredToken(response.token);
  return response;
}

export function requestTwoFactorCode() {
  return postJson('/api/auth/2fa/request/', {});
}

export function verifyTwoFactorCode(code) {
  return postJson('/api/auth/2fa/verify/', { code });
}

export async function registerSupplier(payload) {
  const response = await postJson('/api/auth/register/', payload);
  setStoredToken(response.token);
  return response;
}

export function forgotPassword(identifier) {
  return postJson('/api/auth/forgot-password/', { identifier });
}

export async function logoutUser() {
  try {
    await postJson('/api/auth/logout/', {});
  } finally {
    setStoredToken(null);
  }
}

export function fetchSession() {
  return getJson('/api/auth/session/');
}

export function fetchPublicTenders() {
  return getJson('/api/tenders/public/');
}

export function fetchPublicTenderDetail(slug) {
  return getJson(`/api/tenders/public/${slug}/`);
}

export function submitPublicBid(slug, formData) {
  return postForm(`/api/tenders/public/${slug}/submit/`, formData);
}

export function fetchPublicAwards() {
  return getJson('/api/awards/public/');
}

export function fetchDashboardOverview() {
  return getJson('/api/dashboard/overview/');
}

export function fetchSupplierDashboard() {
  return getJson('/api/supplier/dashboard/');
}

export function fetchOrganizationSettings() {
  return getJson('/api/organization/settings/');
}

export function updateOrganizationSettings(payload) {
  return request('/api/organization/settings/', {
    method: 'PATCH',
    body: payload,
  });
}

export function fetchOrganizationStaff() {
  return getJson('/api/admin/users/');
}

export function updateOrganizationStaff(userId, payload) {
  return request(`/api/admin/users/${userId}/`, {
    method: 'PATCH',
    body: payload instanceof FormData ? payload : JSON.stringify(payload),
  });
}

export function fetchTenders() {
  return getJson('/api/tenders/');
}

export function createTender(formData) {
  return postForm('/api/tenders/', formData);
}

export function fetchTenderStatistics(tenderId) {
  return getJson(`/api/tenders/${tenderId}/statistics/`);
}

export function fetchBidDetail(bidId) {
  return getJson(`/api/bids/${bidId}/`);
}

export async function downloadBidDocumentsArchive(bidId) {
  const token = getStoredToken();
  const headers = new Headers();

  if (token) {
    headers.set('Authorization', `Token ${token}`);
  }

  const response = await fetch(`${API_BASE}/api/bids/${bidId}/documents/archive/`, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    let message = 'Request failed.';
    try {
      const payload = await response.json();
      message = formatApiErrorPayload(payload);
    } catch {
      message = response.statusText || message;
    }

    if (response.status === 401 && token) {
      setStoredToken(null);
    }

    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  const disposition = response.headers.get('content-disposition') || '';
  const fileMatch = disposition.match(/filename="?([^";]+)"?/i);
  return {
    blob: await response.blob(),
    filename: fileMatch?.[1] || `bid-${bidId}-documents.zip`,
  };
}

export async function downloadTenderDocumentsArchive(tenderId) {
  const token = getStoredToken();
  const headers = new Headers();

  if (token) {
    headers.set('Authorization', `Token ${token}`);
  }

  const response = await fetch(`${API_BASE}/api/tenders/${tenderId}/documents/archive/`, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    let message = 'Request failed.';
    try {
      const payload = await response.json();
      message = formatApiErrorPayload(payload);
    } catch {
      message = response.statusText || message;
    }

    if (response.status === 401 && token) {
      setStoredToken(null);
    }

    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  const disposition = response.headers.get('content-disposition') || '';
  const fileMatch = disposition.match(/filename="?([^";]+)"?/i);
  return {
    blob: await response.blob(),
    filename: fileMatch?.[1] || `tender-${tenderId}-bid-documents.zip`,
  };
}

export async function downloadTenderLotDocumentsArchive(tenderId, lotId) {
  const token = getStoredToken();
  const headers = new Headers();

  if (token) {
    headers.set('Authorization', `Token ${token}`);
  }

  const response = await fetch(`${API_BASE}/api/tenders/${tenderId}/lots/${lotId}/documents/archive/`, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    let message = 'Request failed.';
    try {
      const payload = await response.json();
      message = formatApiErrorPayload(payload);
    } catch {
      message = response.statusText || message;
    }

    if (response.status === 401 && token) {
      setStoredToken(null);
    }

    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  const disposition = response.headers.get('content-disposition') || '';
  const fileMatch = disposition.match(/filename="?([^";]+)"?/i);
  return {
    blob: await response.blob(),
    filename: fileMatch?.[1] || `tender-${tenderId}-lot-${lotId}-bid-documents.zip`,
  };
}

export function fetchTenderVersions(tenderId) {
  return getJson(`/api/tenders/${tenderId}/versions/`);
}

export function patchTender(tenderId, payload) {
  return request(`/api/tenders/${tenderId}/`, {
    method: 'PATCH',
    body: payload instanceof FormData ? payload : JSON.stringify(payload),
  });
}

export function updateAccountProfile(payload) {
  return request('/api/account/profile/', {
    method: 'PATCH',
    body: payload instanceof FormData ? payload : JSON.stringify(payload),
  });
}

export function changeAccountPassword(payload) {
  return postJson('/api/account/password/', payload);
}

export function inviteStaffUser(payload) {
  return postJson('/api/admin/users/invite/', payload);
}

export function createTenderLot(tenderId, payload) {
  return postJson(`/api/tenders/${tenderId}/lots/`, payload);
}

export function submitTenderForApproval(tenderId) {
  return postJson(`/api/tenders/${tenderId}/submit-approval/`, {});
}

export function startTenderReview(tenderId, payload = {}) {
  return postJson(`/api/tenders/${tenderId}/start-review/`, payload);
}

export function approveTender(tenderId) {
  return postJson(`/api/tenders/${tenderId}/approve/`, {});
}

export function publishTender(tenderId) {
  return postJson(`/api/tenders/${tenderId}/publish/`, {});
}

export function cancelTender(tenderId, payload) {
  return postJson(`/api/tenders/${tenderId}/cancel/`, payload);
}

export function extendTender(tenderId, formData) {
  return postForm(`/api/tenders/${tenderId}/extend/`, formData);
}

export function republishTender(tenderId, formData) {
  return postForm(`/api/tenders/${tenderId}/republish/`, formData);
}

export function respondToTenderCommittee(tenderId, payload) {
  return postJson(`/api/tenders/${tenderId}/committee/respond/`, payload);
}

export function completeTenderReview(tenderId) {
  return postJson(`/api/tenders/${tenderId}/committee/complete-review/`, {});
}

export function updateTenderOpenPermission(tenderId, payload) {
  return postJson(`/api/tenders/${tenderId}/committee/open-permission/`, payload);
}

export function openNextTenderBid(tenderId, payload = {}) {
  return postJson(`/api/tenders/${tenderId}/open-next-bid/`, payload);
}

export function fetchSupplierPerformance() {
  return getJson('/api/supplier/performance/');
}

export function fetchComplaints() {
  return getJson('/api/complaints/');
}

export function createComplaint(payload) {
  return postJson('/api/complaints/', payload);
}

export function updateComplaintStatus(complaintId, payload) {
  return postJson(`/api/complaints/${complaintId}/status/`, payload);
}

export function fetchNotifications() {
  return getJson('/api/notifications/');
}

export function markNotificationsRead(ids) {
  return postJson('/api/notifications/', {
    ids: Array.isArray(ids) ? ids : [ids],
  });
}

export function fetchAuditLogs(params = {}) {
  return getJson(`/api/audit-logs/${buildQueryString(params)}`);
}

export function fetchEvaluationCriteria(tenderId) {
  return getJson(`/api/tenders/${tenderId}/criteria/`);
}

export function createEvaluationCriterion(tenderId, payload) {
  return postJson(`/api/tenders/${tenderId}/criteria/`, payload);
}

export function evaluateBid(bidId, payload) {
  if (payload instanceof FormData) {
    return request(`/api/bids/${bidId}/evaluate/`, {
      method: 'POST',
      body: payload,
    });
  }
  return postJson(`/api/bids/${bidId}/evaluate/`, payload);
}

export function updateBidStatus(bidId, payload) {
  return postJson(`/api/bids/${bidId}/status/`, payload);
}

export function scoreBidCriterion(bidId, criterionId, payload) {
  return postJson(`/api/bids/${bidId}/criteria/${criterionId}/score/`, payload);
}

export function upsertAward(tenderId, payload) {
  return postJson(`/api/tenders/${tenderId}/award/`, payload);
}

export function fetchMilestones(tenderId, lotId) {
  const query = lotId ? `?lot_id=${lotId}` : '';
  return getJson(`/api/tenders/${tenderId}/milestones/${query}`);
}

export function createMilestone(tenderId, payload) {
  return postJson(`/api/tenders/${tenderId}/milestones/`, payload);
}

export function updateMilestone(tenderId, milestoneId, payload) {
  return request(`/api/tenders/${tenderId}/milestones/${milestoneId}/`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
}

export function deleteMilestone(tenderId, milestoneId, payload = {}) {
  return request(`/api/tenders/${tenderId}/milestones/${milestoneId}/`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
}

export function fetchAiInsights(tenderId) {
  return getJson(`/api/tenders/${tenderId}/ai-insights/`);
}

export function createAiInsight(tenderId, payload) {
  return postJson(`/api/tenders/${tenderId}/ai-insights/`, payload);
}

export function generateAiInsights(tenderId, replacePrevious = true) {
  return postJson(`/api/tenders/${tenderId}/ai-insights/generate/`, {
    replace_previous: replacePrevious,
  });
}

export function seedDemoData() {
  return postJson('/api/seed-demo/', {});
}

export function fetchClarifications(tenderId) {
  const url = tenderId ? `/api/clarifications/?tender_id=${tenderId}` : '/api/clarifications/';
  return getJson(url);
}

export function createClarification(payload) {
  return postJson('/api/clarifications/', payload);
}

export function answerClarification(clarificationId, answer) {
  return postJson(`/api/clarifications/${clarificationId}/answer/`, { answer });
}

export { API_BASE, getStoredToken };
