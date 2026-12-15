import { NextResponse } from 'next/server';
import { requireDocumentPermission } from '@/lib/document-api-auth';
import { runClinicalAIFormat } from '@/lib/clinical-ai';

export async function POST(request) {
  try {
    const body = await request.json();
    const { errorResponse } = await requireDocumentPermission(request, 'create', body?.documentType || null);
    if (errorResponse) return errorResponse;

    const result = await runClinicalAIFormat(body);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API:documents/ai-format] Error:', error);
    return NextResponse.json({ error: error.message || 'AI formatting failed' }, { status: 500 });
  }
}
