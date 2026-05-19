const ROLE_DEFAULT_PERMISSIONS = {
  super_admin: {
    manage_tenders: true,
    edit_tenders: true,
    publish_tenders: true,
    approve_tenders: true,
    evaluate_bids: true,
    extend_tenders: true,
    award_tenders: true,
    manage_contracts: true,
    manage_milestones: true,
    manage_clarifications: true,
    manage_complaints: true,
    view_audit_logs: true,
    manage_organization: true,
  },
  admin: {
    manage_tenders: true,
    edit_tenders: true,
    publish_tenders: true,
    approve_tenders: true,
    evaluate_bids: true,
    extend_tenders: true,
    award_tenders: true,
    manage_contracts: true,
    manage_milestones: true,
    manage_clarifications: true,
    manage_complaints: true,
    view_audit_logs: true,
    manage_organization: true,
  },
  source_leader: {
    manage_tenders: true,
    edit_tenders: true,
    publish_tenders: true,
    approve_tenders: true,
    evaluate_bids: true,
    extend_tenders: true,
    award_tenders: true,
    manage_contracts: true,
    manage_milestones: true,
    manage_clarifications: true,
    manage_complaints: true,
    view_audit_logs: false,
    manage_organization: false,
  },
  procurement_officer: {
    manage_tenders: true,
    edit_tenders: true,
    publish_tenders: true,
    approve_tenders: false,
    evaluate_bids: true,
    extend_tenders: true,
    award_tenders: true,
    manage_contracts: true,
    manage_milestones: true,
    manage_clarifications: true,
    manage_complaints: true,
    view_audit_logs: false,
    manage_organization: false,
  },
  committee_member: {
    manage_tenders: false,
    edit_tenders: false,
    publish_tenders: false,
    approve_tenders: false,
    evaluate_bids: true,
    extend_tenders: false,
    award_tenders: false,
    manage_contracts: false,
    manage_milestones: false,
    manage_clarifications: false,
    manage_complaints: false,
    view_audit_logs: false,
    manage_organization: false,
  },
};

const COMMITTEE_ROLE_DEFAULT_PERMISSIONS = {
  chair: {
    respond_assignment: true,
    complete_review: true,
    grant_opening_permission: true,
    open_bids: true,
    award_tenders: true,
    manage_contracts: true,
    manage_milestones: true,
    answer_clarifications: true,
    manage_complaints: true,
  },
  reviewer: {
    respond_assignment: true,
    complete_review: true,
    grant_opening_permission: false,
    open_bids: false,
    award_tenders: false,
    manage_contracts: false,
    manage_milestones: false,
    answer_clarifications: true,
    manage_complaints: true,
  },
  evaluator: {
    respond_assignment: true,
    complete_review: true,
    grant_opening_permission: true,
    open_bids: true,
    award_tenders: true,
    manage_contracts: true,
    manage_milestones: true,
    answer_clarifications: true,
    manage_complaints: true,
  },
  observer: {
    respond_assignment: true,
    complete_review: false,
    grant_opening_permission: false,
    open_bids: false,
    award_tenders: false,
    manage_contracts: false,
    manage_milestones: false,
    answer_clarifications: false,
    manage_complaints: false,
  },
};

export const STAFF_ROLES = ['super_admin', 'admin', 'source_leader', 'procurement_officer', 'committee_member'];

export function isStaffUser(user) {
  return STAFF_ROLES.includes(user?.role);
}

export function hasUserPermission(user, permissionKey, fallback = false) {
  if (!user) {
    return false;
  }
  if (user.role === 'super_admin') {
    return true;
  }
  const permissions = user.permissions || {};
  if (Object.prototype.hasOwnProperty.call(permissions, permissionKey)) {
    return Boolean(permissions[permissionKey]);
  }
  if (Object.prototype.hasOwnProperty.call(ROLE_DEFAULT_PERMISSIONS[user.role] || {}, permissionKey)) {
    return Boolean(ROLE_DEFAULT_PERMISSIONS[user.role][permissionKey]);
  }
  return fallback;
}

export function hasCommitteeRolePermission(rolePermissions, committeeRole, permissionKey, fallback = false) {
  const mergedPermissions = {
    ...(COMMITTEE_ROLE_DEFAULT_PERMISSIONS[committeeRole] || {}),
    ...(rolePermissions?.[committeeRole] || {}),
  };
  if (Object.prototype.hasOwnProperty.call(mergedPermissions, permissionKey)) {
    return Boolean(mergedPermissions[permissionKey]);
  }
  return fallback;
}
