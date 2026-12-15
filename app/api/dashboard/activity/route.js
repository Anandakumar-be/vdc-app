import { getServerDB } from '@/lib/db'
import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'

export async function GET(request) {
  try {
    const { errorResponse } = requireAuth(request)
    if (errorResponse) return errorResponse

    const supabase = getServerDB()

    const { data, error } = await supabase
      .from('activity_log')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10)

    if (error) {
      console.error(error)
      return NextResponse.json([])
    }

    const formatted = (data || []).map((log) => {
      const date = new Date(log.created_at)

      return {
        id: log.id,
        text: log.text || '',
        subtext: log.subtext || '',
        color: log.color || 'blue',
        time: date.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit'
        })
      }
    })

    return NextResponse.json(formatted)

  } catch (err) {
    console.error(err)
    return NextResponse.json([])
  }
}