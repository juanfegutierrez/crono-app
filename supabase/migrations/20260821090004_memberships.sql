create table memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  rol text not null check (rol in ('owner', 'admin', 'empleado')),
  employee_id uuid references employees(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, org_id)
);

create index memberships_org_id_idx on memberships(org_id);
create index memberships_user_id_idx on memberships(user_id);
