-- Non-destructive performance indexes for Victoria Dental Care clinic tables.
-- Safe to run multiple times (IF NOT EXISTS).

CREATE INDEX IF NOT EXISTS patients_is_deleted_name_idx ON public.patients(is_deleted, name);
CREATE INDEX IF NOT EXISTS patients_is_deleted_created_idx ON public.patients(is_deleted, created_at DESC);
CREATE INDEX IF NOT EXISTS appointments_date_time_idx ON public.appointments(date DESC, time);
CREATE INDEX IF NOT EXISTS treatments_patient_id_idx ON public.treatments(patient_id);
CREATE INDEX IF NOT EXISTS treatments_date_idx ON public.treatments(date DESC);
CREATE INDEX IF NOT EXISTS prescriptions_patient_id_idx ON public.prescriptions(patient_id);
CREATE INDEX IF NOT EXISTS prescriptions_date_idx ON public.prescriptions(date DESC);
CREATE INDEX IF NOT EXISTS activity_log_created_at_idx ON public.activity_log(created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_read_created_idx ON public.notifications(read, created_at DESC);
