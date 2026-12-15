import { getServerDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getCachedValue, getUserCacheKey, setCachedValue } from '@/lib/server-cache';

export async function GET(request) {
  try {
    const { user, errorResponse } = requireAuth(request);
    if (errorResponse) return errorResponse;

    const cacheKey = getUserCacheKey(user, 'unread_count');
    const cached = getCachedValue(cacheKey);
    if (cached !== null) {
      return NextResponse.json(cached, { headers: { 'Cache-Control': 'private, no-store' } });
    }

    const supabase = getServerDB();
    const { count, error } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('read', 0);

    if (error) throw error;
    const payload = { count: count || 0 };
    setCachedValue(cacheKey, payload, 10000);
    return NextResponse.json(payload, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
