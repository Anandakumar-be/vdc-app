import { getServerDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { requireModulePermission } from '@/lib/api-auth';
import { invalidateClinicCache } from '@/lib/server-cache';

function calculateAge(dobString) {
  if (!dobString) return null;
  const birthDate = new Date(dobString);
  if (isNaN(birthDate.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const m = today.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age >= 0 ? age : null;
}

export async function GET(request) {
  try {
    const { errorResponse } = await requireModulePermission(request, 'patients', 'view');
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const showBin = searchParams.get('bin') === 'true';
    const search = searchParams.get('search')?.trim() || '';
    const compact = searchParams.get('compact') === 'true';
    const withMeta = searchParams.get('withMeta') === 'true';
    const pageParam = parseInt(searchParams.get('page') || '1', 10);
    const limitParam = parseInt(searchParams.get('limit') || '0', 10);

    const cols = compact
      ? 'id, name, phone, email, age, gender, created_at'
      : 'id, name, phone, email, age, address, medical_history, is_deleted, created_at, gender';

    const supabase = getServerDB();

    if (withMeta) {
      const safeLimit = Math.min(Math.max(Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 24, 1), 100);
      const safePage = Math.max(Number.isFinite(pageParam) ? pageParam : 1, 1);
      const from = (safePage - 1) * safeLimit;
      const to = from + safeLimit - 1;

      let query = supabase
        .from('patients')
        .select(cols, { count: 'exact' })
        .eq('is_deleted', showBin ? 1 : 0);

      if (search) {
        query = query.or(`name.ilike.%${search}%,phone.ilike.%${search}%,email.ilike.%${search}%,id.ilike.%${search}%,gender.ilike.%${search}%`);
      }

      const { data, count, error } = await query
        .order('name', { ascending: true })
        .range(from, to);

      if (error) throw error;
      const total = count ?? (data?.length || 0);
      return NextResponse.json({
        items: data || [],
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      });
    }

    if (search) {
      const safeLimit = Math.min(Math.max(Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 100, 1), 100);

      const { data, error } = await supabase
        .from('patients')
        .select(cols)
        .eq('is_deleted', showBin ? 1 : 0)
        .or(`name.ilike.%${search}%,phone.ilike.%${search}%,email.ilike.%${search}%,id.ilike.%${search}%`)
        .order('name', { ascending: true })
        .limit(safeLimit);

      if (error) throw error;
      return NextResponse.json(data || []);
    }

    if (Number.isFinite(limitParam) && limitParam > 0) {
      const safeLimit = Math.min(limitParam, 100);
      const { data, error } = await supabase
        .from('patients')
        .select(cols)
        .eq('is_deleted', showBin ? 1 : 0)
        .order('created_at', { ascending: false })
        .limit(safeLimit);
      if (error) throw error;
      return NextResponse.json(data || []);
    }

    // Fetch all active/bin patients in parallel batches to handle the Supabase 1,000 row max limit cleanly
    const batchSize = 1000;
    const batchPromises = [0, 1, 2, 3, 4, 5, 6, 7].map(i =>
      supabase
        .from('patients')
        .select(cols)
        .eq('is_deleted', showBin ? 1 : 0)
        .order('name', { ascending: true })
        .range(i * batchSize, (i + 1) * batchSize - 1)
    );

    const results = await Promise.all(batchPromises);
    for (const r of results) {
      if (r.error) throw r.error;
    }

    const allPatients = results.flatMap(r => r.data || []);
    return NextResponse.json(allPatients);
  } catch (error) {
    console.error('[Patients:GET] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { errorResponse } = await requireModulePermission(request, 'patients', 'create');
    if (errorResponse) return errorResponse;

    const supabase = getServerDB();
    const body = await request.json();

    const id = uuidv4();
    const calculatedAge = body.dob ? calculateAge(body.dob) : (body.age ? parseInt(body.age, 10) : null);

    const { data, error } = await supabase
      .from('patients')
      .insert([
        {
          id,
          name: body.name,
          phone: body.phone || '',
          email: body.email || '',
          age: calculatedAge,
          gender: body.gender || null,
          address: body.address || '',
          medical_history: body.medicalHistory || '',
          is_deleted: 0
        }
      ])
      .select();

    if (error) throw error;

    // Activity Logging for new patients
    const actId = Math.random().toString(36).substring(2, 9);
    await supabase.from('activity_log').insert([
      {
        id: actId,
        text: `New patient registered: ${body.name}`,
        subtext: `Gender: ${body.gender || 'N/A'}, Age: ${calculatedAge || 'N/A'}`,
        patient_id: id
      }
    ]);

    const patient = {
      ...data[0],
      dob: body.dob || '',
      medicalHistory: data[0].medical_history
    };

    invalidateClinicCache();
    return NextResponse.json(patient, { status: 201 });
  } catch (error) {
    console.error('[Patients:POST] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}