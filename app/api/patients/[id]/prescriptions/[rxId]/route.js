import { NextResponse } from 'next/server';
import { getServerDB } from '@/lib/db';
import { requireModulePermission } from '@/lib/api-auth';
import { invalidateClinicCache } from '@/lib/server-cache';

export async function DELETE(request, { params }) {
  try {
    const { errorResponse } = await requireModulePermission(request, 'prescriptions', 'delete');
    if (errorResponse) return errorResponse;

    const { id: patientId, rxId } = await params;

    const supabase = getServerDB();

    const { error } = await supabase
      .from('prescriptions')
      .delete()
      .eq('id', rxId)
      .eq('patient_id', patientId);

    if (error) {
      throw error;
    }

    invalidateClinicCache();
    return NextResponse.json({ success: true, message: 'Prescription deleted successfully' });
  } catch (error) {
    console.error('Delete prescription error:', error);
    return NextResponse.json({ error: 'Failed to delete prescription' }, { status: 500 });
  }
}
