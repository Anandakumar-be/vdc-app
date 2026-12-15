import { getServerDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/api-auth';
import { invalidateClinicCache } from '@/lib/server-cache';

export async function POST(request, { params }) {
  try {
    const { errorResponse } = await requireModulePermission(request, 'patients', 'delete');
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const supabase = getServerDB();
    const { error } = await supabase
      .from('patients')
      .update({ is_deleted: 0 })
      .eq('id', id);

    if (error) throw error;
    invalidateClinicCache();
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
