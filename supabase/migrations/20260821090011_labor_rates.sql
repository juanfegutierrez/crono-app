create table labor_rates (
  id uuid primary key default gen_random_uuid(),
  pais text not null,
  vigente_desde date not null,
  vigente_hasta date,
  hora_nocturna_inicio time not null,
  hora_nocturna_fin time not null,
  recargo_nocturno_pct numeric(5,4) not null,
  extra_diurna_pct numeric(5,4) not null,
  extra_nocturna_pct numeric(5,4) not null,
  recargo_dominical_festivo_pct numeric(5,4) not null,
  extra_dominical_diurna_pct numeric(5,4) not null,
  extra_dominical_nocturna_pct numeric(5,4) not null,
  recargo_nocturno_dominical_pct numeric(5,4) not null,
  horas_semana_legal numeric(5,2) not null
);

create index labor_rates_pais_vigencia_idx on labor_rates(pais, vigente_desde);
