import { NextResponse } from 'next/server';
import { getAuthUser } from './auth';
import { hasPermission } from './rbac';

/**
 * Authenticates the request and verifies RBAC permission for discharge_documents.
 * Returns { user, errorResponse }.
 */
export async function requireDocumentPermission(request, action = 'view', documentType = null) {
  const user = getAuthUser(request);
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Unauthorized: Please sign in to access clinic documents.' }, { status: 401 }),
    };
  }

  const permitted = await hasPermission(user.role, 'discharge_documents', action);
  if (!permitted) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Forbidden: You do not have permission to perform this action on discharge documents.' }, { status: 403 }),
    };
  }

  const role = String(user.role || '').toLowerCase().trim();
  if (role === 'accountant' && documentType && documentType !== 'receipt') {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Forbidden: Accountant role can only generate or export Receipts.' }, { status: 403 }),
    };
  }

  return { user, errorResponse: null };
}
