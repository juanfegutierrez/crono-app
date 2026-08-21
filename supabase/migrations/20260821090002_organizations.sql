create table organizations (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  nit text,
  pais text not null default 'CO',
  zona_horaria text not null default 'America/Bogota',
  plan text not null default 'trial',
  estado text not null default 'activa' check (estado in ('activa', 'suspendida', 'cancelada')),
  created_at timestamptz not null default now()
);
