create table employees (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  nombre text not null,
  documento text,
  email text,
  centro_costo text,
  fecha_ingreso date not null default current_date,
  fecha_retiro date,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create index employees_org_id_idx on employees(org_id);
