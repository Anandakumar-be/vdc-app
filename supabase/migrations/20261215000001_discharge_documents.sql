-- Migration: Discharge Summary & Receipt Documents with Version History, RLS & Performance Indexes
-- Execute this in the Supabase SQL Editor (Dashboard -> SQL Editor).

CREATE TABLE IF NOT EXISTS public.discharge_documents (
  id TEXT PRIMARY KEY,
  document_group_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  parent_document_id TEXT REFERENCES public.discharge_documents(id) ON DELETE SET NULL,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN ('discharge_summary', 'receipt', 'both')),
  document_number TEXT NOT NULL,
  file_number TEXT,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ta', 'bilingual')),
  document_date TEXT NOT NULL,
  patient_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  clinical_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  receipt_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ai_warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  idempotency_key TEXT UNIQUE,
  pdf_url TEXT,
  storage_path TEXT,
  created_by_id TEXT,
  created_by_name TEXT,
  created_by_role TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS discharge_documents_patient_id_idx ON public.discharge_documents(patient_id);
CREATE INDEX IF NOT EXISTS discharge_documents_group_id_idx ON public.discharge_documents(document_group_id);
CREATE INDEX IF NOT EXISTS discharge_documents_created_at_idx ON public.discharge_documents(created_at DESC);
CREATE INDEX IF NOT EXISTS discharge_documents_idempotency_idx ON public.discharge_documents(idempotency_key);
CREATE INDEX IF NOT EXISTS discharge_documents_patient_created_idx ON public.discharge_documents(patient_id, created_at DESC);

-- Helpful non-destructive query indexes on core clinic tables
CREATE INDEX IF NOT EXISTS patients_is_deleted_name_idx ON public.patients(is_deleted, name);
CREATE INDEX IF NOT EXISTS appointments_date_idx ON public.appointments(date DESC);
CREATE INDEX IF NOT EXISTS treatments_patient_id_idx ON public.treatments(patient_id);
CREATE INDEX IF NOT EXISTS prescriptions_patient_id_idx ON public.prescriptions(patient_id);

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION public.set_discharge_documents_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_discharge_documents_updated_at ON public.discharge_documents;
CREATE TRIGGER trg_discharge_documents_updated_at
BEFORE UPDATE ON public.discharge_documents
FOR EACH ROW
EXECUTE FUNCTION public.set_discharge_documents_updated_at();

-- Safely copy any existing fallback discharge documents from prescriptions into discharge_documents
DO $$
DECLARE
  rec RECORD;
  payload JSONB;
BEGIN
  FOR rec IN
    SELECT * FROM public.prescriptions WHERE diagnosis LIKE '[VDC_DOC:%'
  LOOP
    BEGIN
      payload := rec.medications::jsonb;
      INSERT INTO public.discharge_documents (
        id, document_group_id, version, parent_document_id, patient_id,
        document_type, document_number, file_number, language, document_date,
        patient_snapshot, clinical_data, receipt_data, total_amount, ai_warnings,
        idempotency_key, pdf_url, storage_path, created_by_id, created_by_name,
        created_by_role, created_at, updated_at
      )
      VALUES (
        rec.id,
        COALESCE(payload->>'document_group_id', rec.id),
        COALESCE((payload->>'version')::integer, 1),
        NULLIF(payload->>'parent_document_id', ''),
        NULLIF(rec.patient_id::text, '')::uuid,
        COALESCE(payload->>'document_type', 'both'),
        COALESCE(payload->>'document_number', 'VDC-' || UPPER(RIGHT(rec.id, 6))),
        COALESCE(payload->>'file_number', ''),
        COALESCE(payload->>'language', 'en'),
        COALESCE(payload->>'document_date', rec.date, CURRENT_DATE::text),
        COALESCE(payload->'patient_snapshot', '{}'::jsonb),
        COALESCE(payload->'clinical_data', '{}'::jsonb),
        COALESCE(payload->'receipt_data', '{}'::jsonb),
        COALESCE(rec.total_amount, 0),
        COALESCE(payload->'ai_warnings', '[]'::jsonb),
        NULLIF(COALESCE(rec.notes, payload->>'idempotency_key'), ''),
        COALESCE(rec.pdf_url, '/api/documents/' || rec.id || '/pdf'),
        NULLIF(payload->>'storage_path', ''),
        NULLIF(payload->>'created_by_id', ''),
        COALESCE(payload->>'created_by_name', 'Staff'),
        COALESCE(payload->>'created_by_role', 'staff'),
        COALESCE(rec.created_at, NOW()),
        NOW()
      )
      ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      -- Skip malformed legacy rows without aborting migration
      RAISE NOTICE 'Skipped migrating legacy row %: %', rec.id, SQLERRM;
    END;
  END LOOP;
END $$;

-- Enable Row Level Security (service_role bypasses RLS automatically on the server)
ALTER TABLE public.discharge_documents ENABLE ROW LEVEL SECURITY;

-- Policy for authenticated Supabase sessions
DROP POLICY IF EXISTS "discharge_documents_authenticated_all" ON public.discharge_documents;
CREATE POLICY "discharge_documents_authenticated_all"
  ON public.discharge_documents
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Note: Set SUPABASE_SERVICE_ROLE_KEY in your server environment (.env.local / Vercel)
-- so Next.js API routes bypass RLS securely while anonymous browser clients have zero direct PostgREST access.

-- Seed RBAC permissions for discharge_documents if roles & permissions tables exist
DO $$
BEGIN
  IF to_regclass('public.roles') IS NOT NULL AND to_regclass('public.permissions') IS NOT NULL THEN
    INSERT INTO public.permissions (id, role_id, module, can_view, can_create, can_edit, can_delete, can_refund, can_manage, can_export)
    SELECT 'perm-' || r.id || '-disch', r.id, 'discharge_documents',
      CASE WHEN r.id IN ('super_admin', 'admin', 'dentist', 'receptionist', 'accountant') THEN true ELSE false END,
      CASE WHEN r.id IN ('super_admin', 'admin', 'dentist', 'receptionist', 'accountant') THEN true ELSE false END,
      CASE WHEN r.id IN ('super_admin', 'admin', 'dentist', 'receptionist') THEN true ELSE false END,
      CASE WHEN r.id IN ('super_admin', 'admin') THEN true ELSE false END,
      false,
      CASE WHEN r.id IN ('super_admin', 'admin') THEN true ELSE false END,
      CASE WHEN r.id IN ('super_admin', 'admin', 'dentist', 'receptionist', 'accountant') THEN true ELSE false END
    FROM public.roles r
    ON CONFLICT (role_id, module) DO NOTHING;
  END IF;
END $$;

-- Private Storage bucket for generated Discharge Summary & Receipt PDFs
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('discharge-documents', 'discharge-documents', false, 10485760, ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- Storage RLS policy for authenticated / service access (skipped safely if managed by Supabase Storage admin)
DO $$
BEGIN
  DROP POLICY IF EXISTS "discharge_documents_storage_authenticated" ON storage.objects;
  CREATE POLICY "discharge_documents_storage_authenticated"
    ON storage.objects
    FOR ALL
    TO authenticated
    USING (bucket_id = 'discharge-documents')
    WITH CHECK (bucket_id = 'discharge-documents');
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Skipped storage.objects policy change due to table ownership; service_role bypasses storage RLS.';
END $$;
