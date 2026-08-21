create table time_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  fecha date not null,
  ingreso timestamptz,
  salida_almuerzo timestamptz,
  regreso_almuerzo timestamptz,
  salida timestamptz,
  origen text not null default 'web' check (origen in ('web', 'movil', 'import')),
  estado text not null default 'borrador' check (estado in ('borrador', 'enviado', 'aprobado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, fecha)
);

create index time_entries_org_id_idx on time_entries(org_id);
create index time_entries_employee_fecha_idx on time_entries(employee_id, fecha);
