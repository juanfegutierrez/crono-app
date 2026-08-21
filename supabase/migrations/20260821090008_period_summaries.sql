create table period_summaries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  period_id uuid not null references periods(id) on delete cascade,
  cuota_horas numeric(6,2) not null,
  minutos jsonb not null,
  valor_pesos jsonb not null,
  created_at timestamptz not null default now(),
  unique (employee_id, period_id)
);

create index period_summaries_org_id_idx on period_summaries(org_id);
