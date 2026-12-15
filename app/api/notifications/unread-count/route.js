import { getServerDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';

export async function GET(request) {
  try {
    const { errorResponse } = requireAuth(request);
    if (errorResponse) return errorResponse;

    const supabase = getServerDB();
    const { count, error } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('read', 0);

    if (error) throw error;
    return NextResponse.json({ count });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
