import { getDB } from '@/lib/db'
import { NextResponse } from 'next/server'
import { v4 as uuidv4 } from 'uuid'

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const showBin = searchParams.get('bin') === 'true'
    const search = searchParams.get('search')

    const supabase = getDB()

    if (search && search.trim()) {
      const q = search.trim()
      const { data, error } = await supabase
        .from('patients')
        .select('id, name, phone, email, age, address, medical_history, is_deleted, created_at')
        .eq('is_deleted', showBin ? 1 : 0)
        .or(`name.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%,id.ilike.%${q}%`)
        .order('name', { ascending: true })
        .limit(100)

      if (error) throw error
      return NextResponse.json(data || [])
    }

    // Fetch all active/bin patients in parallel batches to handle the Supabase 1,000 row max limit cleanly
    const batchSize = 1000
    const batchPromises = [0, 1, 2, 3, 4, 5, 6, 7].map(i =>
      supabase
        .from('patients')
        .select('id, name, phone, email, age, address, medical_history, is_deleted, created_at')
        .eq('is_deleted', showBin ? 1 : 0)
        .order('name', { ascending: true })
        .range(i * batchSize, (i + 1) * batchSize - 1)
    )

    const results = await Promise.all(batchPromises)
    for (const r of results) {
      if (r.error) throw r.error
    }

    const allPatients = results.flatMap(r => r.data || [])
    return NextResponse.json(allPatients)
  } catch (error) {
    console.error('[Patients:GET] Error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const supabase = getDB()
    const body = await request.json()

    const id = uuidv4()

    const { data, error } = await supabase
      .from('patients')
      .insert([
        {
          id,
          name: body.name,
          phone: body.phone || '',
          email: body.email || '',
          age: body.age ? parseInt(body.age) : null,
          address: body.address || '',
          medical_history: body.medicalHistory || '',
          is_deleted: 0
        }
      ])
      .select()

    if (error) throw error

    // Activity Logging for new patients
    const actId = Math.random().toString(36).substring(2, 9);
    await supabase.from('activity_log').insert([
      {
        id: actId,
        text: `New patient registered: ${body.name}`,
        subtext: `Age: ${body.age || 'N/A'}`,
        patient_id: id
      }
    ]);

    const patient = {
      ...data[0],
      medicalHistory: data[0].medical_history
    };

    return NextResponse.json(patient, { status: 201 })
  } catch (error) {
    console.error('[Patients:POST] Error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}