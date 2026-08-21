create table periods (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  mes smallint not null check (mes between 1 and 12),
  anio smallint not null check (anio between 2020 and 2100),
  estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  cerrado_por uuid references auth.users(id),
  cerrado_en timestamptz,
  unique (org_id, mes, anio)
);

create index periods_org_id_idx on periods(org_id);
