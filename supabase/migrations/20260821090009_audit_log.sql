create table audit_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  entidad text not null,
  entidad_id uuid not null,
  antes jsonb,
  despues jsonb,
  actor uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index audit_log_org_id_idx on audit_log(org_id);
