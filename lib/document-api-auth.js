import { NextResponse } from 'next/server';
import { getAuthUser } from './auth';
import { hasPermission } from './rbac';
import { getDocumentPermissions, normalizeClinicRole } from './document-rbac';

/**
 * Authenticates the request and verifies granular RBAC permission for discharge_documents.
 * Returns { user, role, perms, errorResponse }.
 */
export async function requireDocumentPermission(request, action = 'view', documentType = null) {
  const user = getAuthUser(request);
  if (!user) {
    return {
      user: null,
      role: '',
      perms: getDocumentPermissions(''),
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Please sign in to access clinic documents.' },
        { status: 401 }
      ),
    };
  }

  const role = normalizeClinicRole(user.role);
  const perms = getDocumentPermissions(role);

  const permitted = await hasPermission(user.role, 'discharge_documents', action);
  if (!permitted || !perms.canViewDocuments) {
    return {
      user: null,
      role,
      perms,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: You do not have permission to perform this action on discharge documents.' },
        { status: 403 }
      ),
    };
  }

  // Delete is strictly restricted to Admin / Super Admin
  if (action === 'delete' && !perms.canDeleteDocuments) {
    return {
      user: null,
      role,
      perms,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Only an Administrator can delete saved documents.' },
        { status: 403 }
      ),
    };
  }

  // Approval action is strictly restricted to Doctor / Admin
  if (action === 'approve' && !perms.canApproveClinical) {
    return {
      user: null,
      role,
      perms,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Only an authorized Doctor or Admin can approve clinical discharge summaries.' },
        { status: 403 }
      ),
    };
  }

  // Document-type restrictions by role
  if (role === 'accountant' && documentType && documentType !== 'receipt') {
    return {
      user: null,
      role,
      perms,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Accountant role can only generate, save, or export Receipts.' },
        { status: 403 }
      ),
    };
  }

  if (role === 'receptionist' && (action === 'create' || action === 'edit') && documentType === 'discharge_summary') {
    return {
      user: null,
      role,
      perms,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Receptionist role cannot independently create or edit clinical-only Discharge Summaries.' },
        { status: 403 }
      ),
    };
  }

  return { user, role, perms, errorResponse: null };
}
