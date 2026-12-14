create table if not exists public.fieldflow_backup_recipients (
 id uuid primary key default gen_random_uuid(),
 email text not null,
 active boolean not null default true,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint fieldflow_backup_recipients_email_format check (email = lower(btrim(email)) and email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$'),
 constraint fieldflow_backup_recipients_email_unique unique(email)
);
create index if not exists fieldflow_backup_recipients_active_idx on public.fieldflow_backup_recipients(active);
alter table public.fieldflow_backup_recipients enable row level security;
revoke all on public.fieldflow_backup_recipients from anon, authenticated;
grant all on public.fieldflow_backup_recipients to service_role;
