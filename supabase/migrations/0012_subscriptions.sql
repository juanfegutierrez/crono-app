create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade unique,
  plan text not null default 'trial',
  asientos int not null default 5,
  estado text not null default 'trial' check (estado in ('trial', 'activa', 'vencida', 'cancelada')),
  proveedor_pago text,
  created_at timestamptz not null default now()
);
