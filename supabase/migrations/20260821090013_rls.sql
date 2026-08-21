create or replace function is_member_of(target_org uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select exists (
      select 1 from memberships m
      where m.org_id = target_org and m.user_id = auth.uid()
    )
  $$;

create or replace function has_role_in(target_org uuid, roles text[]) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select exists (
      select 1 from memberships m
      where m.org_id = target_org and m.user_id = auth.uid() and m.rol = any(roles)
    )
  $$;

create or replace function employee_id_propio(target_org uuid) returns uuid
  language sql stable security definer set search_path = public
  as $$
    select employee_id from memberships
    where org_id = target_org and user_id = auth.uid()
    limit 1
  $$;

create or replace function organizacion_sin_miembros(target_org uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select not exists (select 1 from memberships m2 where m2.org_id = target_org)
  $$;

-- organizations
alter table organizations enable row level security;
create policy organizations_select on organizations for select using (is_member_of(id));
create policy organizations_update on organizations for update using (has_role_in(id, array['owner']));
-- Nota para quien construya el registro de organizaciones en la API: no uses
-- `insert into organizations (...) returning id` para el alta — RETURNING exige
-- que la fila nueva pase organizations_select (is_member_of), pero en el instante
-- del INSERT no existe membership aún. Genera el id en el cliente/servidor antes del
-- INSERT (ver patrón en rls.test.ts, arranque de registro propio). Sin este patrón,
-- RETURNING falla con RLS policy violation aunque el INSERT mismo hubiera tenido éxito.
-- Cualquier usuario autenticado puede crear una organización nueva: en el
-- momento del INSERT todavía no existe ninguna membresía que consultar
-- (es la operación de arranque del registro propio, spec §5). El
-- aislamiento real empieza en la siguiente política, sobre memberships.
create policy organizations_insert on organizations for insert to authenticated with check (true);

-- employees
alter table employees enable row level security;
create policy employees_select on employees for select using (is_member_of(org_id));
create policy employees_write on employees for all
  using (has_role_in(org_id, array['owner', 'admin']))
  with check (has_role_in(org_id, array['owner', 'admin']));

-- memberships
alter table memberships enable row level security;
create policy memberships_select on memberships for select
  using (user_id = auth.uid() or has_role_in(org_id, array['owner', 'admin']));
-- Arranque: un usuario puede insertar SU PROPIA membresía como owner solo
-- si la organización todavía no tiene ninguna membresía — es decir, solo
-- para convertirse en el primer owner de una organización recién creada
-- (organizations_insert, arriba). Una vez existe un owner, esta condición
-- es falsa para cualquiera y memberships_write manda.
-- Nota: organizacion_sin_miembros(org_id) es una función security-definer porque
-- los subqueries inline en políticas ven la tabla a través del filtro RLS del usuario:
-- sin security definer, un atacante sin memberships en ninguna org vería cero filas,
-- haciendo que not exists(...) fuera siempre true. La función ejecuta con permisos
-- de superusuario, viendo la tabla real sin filtros.
create policy memberships_insert_self_owner on memberships for insert to authenticated
  with check (
    user_id = auth.uid()
    and rol = 'owner'
    and organizacion_sin_miembros(org_id)
  );
create policy memberships_write on memberships for all
  using (has_role_in(org_id, array['owner']))
  with check (has_role_in(org_id, array['owner']));

-- work_policies
alter table work_policies enable row level security;
create policy work_policies_select on work_policies for select using (is_member_of(org_id));
create policy work_policies_write on work_policies for all
  using (has_role_in(org_id, array['owner', 'admin']))
  with check (has_role_in(org_id, array['owner', 'admin']));

-- time_entries: owner/admin ven y editan todo; empleado solo lo suyo, y solo mientras está en borrador
alter table time_entries enable row level security;
create policy time_entries_select on time_entries for select using (
  has_role_in(org_id, array['owner', 'admin'])
  or employee_id = employee_id_propio(org_id)
);
create policy time_entries_insert on time_entries for insert with check (
  has_role_in(org_id, array['owner', 'admin'])
  or employee_id = employee_id_propio(org_id)
);
create policy time_entries_update on time_entries for update using (
  has_role_in(org_id, array['owner', 'admin'])
  or (employee_id = employee_id_propio(org_id) and estado = 'borrador')
);

-- periods
alter table periods enable row level security;
create policy periods_select on periods for select using (is_member_of(org_id));
create policy periods_write on periods for all
  using (has_role_in(org_id, array['owner', 'admin']))
  with check (has_role_in(org_id, array['owner', 'admin']));

-- period_summaries
alter table period_summaries enable row level security;
create policy period_summaries_select on period_summaries for select using (
  has_role_in(org_id, array['owner', 'admin'])
  or employee_id = employee_id_propio(org_id)
);

-- audit_log: solo owner/admin
alter table audit_log enable row level security;
create policy audit_log_select on audit_log for select using (has_role_in(org_id, array['owner', 'admin']));

-- subscriptions: solo owner
alter table subscriptions enable row level security;
create policy subscriptions_select on subscriptions for select using (has_role_in(org_id, array['owner']));

-- holidays y labor_rates son globales: cualquier usuario autenticado puede leerlas
alter table holidays enable row level security;
create policy holidays_select on holidays for select to authenticated using (true);

alter table labor_rates enable row level security;
create policy labor_rates_select on labor_rates for select to authenticated using (true);
