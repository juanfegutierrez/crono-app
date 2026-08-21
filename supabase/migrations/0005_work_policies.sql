create table work_policies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  vigente_desde date not null,
  vigente_hasta date,
  dias_semana smallint not null check (dias_semana between 1 and 7),
  cuota_mensual numeric(6,2),
  descuento_almuerzo boolean not null default true,
  regla_domingo text not null default 'excluido',
  regla_festivo text not null default 'credito_fijo',
  valor_hora_ordinaria numeric(12,2) not null check (valor_hora_ordinaria > 0),
  created_at timestamptz not null default now()
);

create index work_policies_org_id_idx on work_policies(org_id);
