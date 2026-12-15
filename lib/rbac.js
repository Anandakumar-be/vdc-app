import { getDB } from './db';

/**
 * Checks if a user role has the required permission for a module and action.
 * Uses a hybrid approach: queries the permissions table, and falls back to static rules.
 * 
 * @param {string} role - The user role code (e.g., 'admin', 'dentist')
 * @param {string} module - The system module (e.g., 'patients', 'billing')
 * @param {string} action - The action (e.g., 'view', 'create', 'edit', 'delete', 'refund', 'manage', 'export')
 * @returns {Promise<boolean>} - True if permitted, false otherwise
 */
export async function hasPermission(role, module, action) {
  if (!role) return false;
  
  // Super Admin, Admin, and Doctor roles always have full access
  const lowerRole = normalizeRole(role);
  if (lowerRole === 'admin' || lowerRole === 'super_admin' || lowerRole === 'doctor') {
    return true;
  }

  try {
    const supabase = getDB();
    const { data, error } = await supabase
      .from('permissions')
      .select('*')
      .eq('role_id', lowerRole)
      .eq('module', module.toLowerCase())
      .single();

    if (!error && data) {
      // Map action to corresponding column
      const columnMap = {
        view: 'can_view',
        create: 'can_create',
        edit: 'can_edit',
        delete: 'can_delete',
        refund: 'can_refund',
        manage: 'can_manage',
        export: 'can_export'
      };

      const col = columnMap[action.toLowerCase()];
      if (col && data[col] !== undefined) {
        return !!data[col];
      }
    }
  } catch (err) {
    console.warn('[RBAC] Database query failed, using static fallback rules:', err);
  }

  // Fallback to static rules if database query fails or row isn't found
  return checkStaticPermission(lowerRole, module.toLowerCase(), action.toLowerCase());
}

function normalizeRole(role) {
  const r = String(role || '').toLowerCase().trim();
  if (r === 'reception') return 'receptionist';
  return r;
}

/**
 * Fallback static permission rules.
 */
function checkStaticPermission(rawRole, module, action) {
  const role = normalizeRole(rawRole);
  if (role === 'admin' || role === 'super_admin' || role === 'doctor') return true;

  if (module === 'discharge_documents') {
    if (role === 'dentist' || role === 'receptionist') {
      return ['view', 'create', 'edit', 'export'].includes(action);
    }
    if (role === 'accountant') {
      // Accountant can view and create/export receipts, but not edit clinical discharge summaries or delete records
      return ['view', 'create', 'export'].includes(action);
    }
    // Assistants and unknown roles are restricted from sensitive discharge summaries & financial documents
    return false;
  }

  if (role === 'receptionist') {
    if (module === 'patients' || module === 'appointments' || module === 'follow_ups' || module === 'reminders' || module === 'notifications') return true;
    if (module === 'dashboard' && action === 'view') return true;
    return false;
  }

  if (role === 'dentist') {
    if (module === 'treatments' || module === 'prescriptions' || module === 'clinical_records' || module === 'expenses' || module === 'follow_ups' || module === 'notifications') return true;
    if (module === 'patients' && action === 'view') return true;
    if (module === 'dashboard' && action === 'view') return true;
    if (module === 'appointments' && action === 'view') return true;
    return false;
  }

  if (role === 'accountant') {
    if (module === 'billing' || module === 'reports' || module === 'revenue' || module === 'expenses' || module === 'outstanding' || module === 'notifications') return true;
    if (module === 'dashboard' && action === 'view') return true;
    if (module === 'patients' && action === 'view') return true;
    return false;
  }

  if (role === 'assistant') {
    if (module === 'patients' && action === 'view') return true;
    if (module === 'appointments' && action === 'view') return true;
    if (module === 'treatments' && action === 'view') return true;
    if (module === 'notifications') return true;
    if (module === 'dashboard' && action === 'view') return true;
    return false;
  }

  return false;
}
