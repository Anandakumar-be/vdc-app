import { NextResponse } from 'next/server';
import { requireDocumentPermission } from '@/lib/document-api-auth';
import { runClinicalAIFormat } from '@/lib/clinical-ai';

export async function POST(request) {
  try {
    const body = await request.json();
    const documentType = body?.documentType || null;
    const { role, perms, errorResponse } = await requireDocumentPermission(request, 'create', documentType);
    if (errorResponse) return errorResponse;

    const inputPayload =
      role === 'accountant'
        ? { ...body, documentType: 'receipt', clinical: {} }
        : !perms.canEditClinical && body?.clinicalLocked
        ? { ...body, clinical: {} }
        : body;

    const result = await runClinicalAIFormat(inputPayload);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API:documents/ai-format] Error:', error);
    return NextResponse.json({ error: error.message || 'AI formatting failed' }, { status: 500 });
  }
}
