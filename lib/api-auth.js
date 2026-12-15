import { NextResponse } from 'next/server';
import { getAuthUser } from './auth';
import { hasPermission } from './rbac';

export function requireAuth(request) {
  const user = getAuthUser(request);
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Authentication required.' },
        { status: 401 }
      ),
    };
  }
  return { user, errorResponse: null };
}

export function requireRoles(request, allowedRoles = ['admin', 'super_admin']) {
  const { user, errorResponse } = requireAuth(request);
  if (errorResponse) return { user: null, errorResponse };

  const role = String(user.role || '').toLowerCase().trim();
  const normalizedAllowed = allowedRoles.map((r) => String(r).toLowerCase().trim());
  if (!normalizedAllowed.includes(role)) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Permission Denied. Please contact your administrator.' },
        { status: 403 }
      ),
    };
  }
  return { user, errorResponse: null };
}

export async function requireModulePermission(request, moduleName, action = 'view') {
  const { user, errorResponse } = requireAuth(request);
  if (errorResponse) return { user: null, errorResponse };

  const permitted = await hasPermission(user.role, moduleName, action);
  if (!permitted) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Permission Denied. Please contact your administrator.' },
        { status: 403 }
      ),
    };
  }
  return { user, errorResponse: null };
}
