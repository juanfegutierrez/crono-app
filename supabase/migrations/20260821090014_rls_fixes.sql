-- Correcciones de RLS surgidas de la revisión final de la rama (ejecutada contra
-- Postgres real como rol `authenticated`). Migración nueva a propósito: 0013 ya
-- está aplicada y no se reescribe.
-- Postgres no tiene `create or replace policy`, así que toda política que cambia
-- se reemplaza con drop + create.

-- ---------------------------------------------------------------------------
-- Hallazgo 1 (CRÍTICO): una organización sin miembros podía ser reclamada por
-- cualquier extraño que conociera su UUID.
--
-- `organizacion_sin_miembros(org_id)` no distingue dos situaciones muy distintas:
-- (a) la organización acaba de crearse y aún no tiene su primer owner — el caso
-- de arranque que la política quiere permitir; y (b) la organización quedó
-- "abandonada" porque su último owner se fue o fue removido, pero conserva
-- intacto todo su historial de nómina. Sin más información las dos se ven igual,
-- así que cualquiera podía adueñarse de (b).
--
-- Se registra quién creó cada organización y se exige que el reclamante sea esa
-- misma persona, ADEMÁS de que la organización siga sin miembros.
alter table organizations
  add column created_by uuid references auth.users(id) default auth.uid();

-- Security definer por la misma razón que organizacion_sin_miembros (ver 0013):
-- un subquery inline en la política vería `organizations` a través de
-- organizations_select, que exige is_member_of — y en el instante del arranque
-- todavía no hay membresía. La función lee la tabla real, sin filtro.
create or replace function es_creador_de(target_org uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select exists (
      select 1 from organizations o
      where o.id = target_org and o.created_by = auth.uid()
    )
  $$;

drop policy memberships_insert_self_owner on memberships;
create policy memberships_insert_self_owner on memberships for insert to authenticated
  with check (
    user_id = auth.uid()
    and rol = 'owner'
    and es_creador_de(org_id)
    and organizacion_sin_miembros(org_id)
  );

-- ---------------------------------------------------------------------------
-- Hallazgo 2 (CRÍTICO): un empleado podía insertar su jornada directamente en
-- estado 'aprobado'. El WITH CHECK anterior solo miraba de quién era la fila,
-- nunca en qué estado nacía — saltándose por completo el paso de aprobación del
-- owner/admin en un producto cuyo trabajo entero es calcular horas extra a
-- partir de esos registros.
--
-- Hallazgo 3: time_entries_update no tenía WITH CHECK explícito, así que
-- Postgres reutilizaba el USING para validar también la fila NUEVA — exigiendo
-- estado = 'borrador' DESPUÉS del UPDATE, lo que hacía imposible el paso
-- borrador → enviado, es decir el flujo central del producto.
drop policy time_entries_insert on time_entries;
create policy time_entries_insert on time_entries for insert with check (
  has_role_in(org_id, array['owner', 'admin'])
  or (employee_id = employee_id_propio(org_id) and estado = 'borrador')
);

drop policy time_entries_update on time_entries;
create policy time_entries_update on time_entries for update
  -- USING: qué filas puede tocar el empleado — solo las suyas en borrador.
  using (
    has_role_in(org_id, array['owner', 'admin'])
    or (employee_id = employee_id_propio(org_id) and estado = 'borrador')
  )
  -- WITH CHECK: en qué estado puede dejarlas — borrador o enviado, nunca
  -- aprobado. Combinado con el USING, el empleado hace borrador → enviado una
  -- sola vez y ahí pierde el control de la fila; aprobar es del owner/admin.
  with check (
    has_role_in(org_id, array['owner', 'admin'])
    or (employee_id = employee_id_propio(org_id) and estado in ('borrador', 'enviado'))
  );

-- ---------------------------------------------------------------------------
-- Hallazgo 5: time_entries no tenía política de DELETE. Sin política, el comando
-- queda denegado para `authenticated`, pero de forma silenciosa (0 filas, sin
-- error): la API vería un éxito que no borró nada. Se hace explícito, acotado a
-- owner/admin.
create policy time_entries_delete on time_entries for delete
  using (has_role_in(org_id, array['owner', 'admin']));

-- ---------------------------------------------------------------------------
-- Hallazgo 4: audit_log y period_summaries tenían RLS activo con solo política
-- de SELECT, así que la API no podía escribirlas sin caer en una conexión
-- service_role — exactamente la deuda técnica que este plan existe para
-- eliminar (spec §5, "RLS real esta vez").

-- audit_log: cualquier miembro de la organización puede registrar una entrada,
-- pero solo a su propio nombre. Deliberadamente NO hay política de UPDATE ni de
-- DELETE: eso es lo que hace la bitácora inmutable.
create policy audit_log_insert on audit_log for insert to authenticated
  with check (is_member_of(org_id) and actor = auth.uid());

-- period_summaries: escritura completa para owner/admin, que son quienes
-- disparan el cierre de periodo.
create policy period_summaries_write on period_summaries for all
  using (has_role_in(org_id, array['owner', 'admin']))
  with check (has_role_in(org_id, array['owner', 'admin']));

-- ---------------------------------------------------------------------------
-- Hallazgo 6: employees_write era `for all`, así que permitía DELETE — y el
-- `on delete cascade` de time_entries.employee_id y period_summaries.employee_id
-- destruía en silencio todo el historial aprobado del empleado. La tabla ya
-- tiene `activo` y `fecha_retiro` para el retiro blando, que es la ruta
-- correcta; el borrado en duro simplemente no debía ser alcanzable por aquí.
-- Se parte en dos políticas más estrechas y se deja el DELETE sin política.
drop policy employees_write on employees;
create policy employees_insert on employees for insert
  with check (has_role_in(org_id, array['owner', 'admin']));
create policy employees_update on employees for update
  using (has_role_in(org_id, array['owner', 'admin']))
  with check (has_role_in(org_id, array['owner', 'admin']));

-- ---------------------------------------------------------------------------
-- Hallazgo 9: el seed de labor_rates no era idempotente — reaplicarlo (acción
-- de operación perfectamente normal) duplicaba las 6 filas, porque no existía
-- ninguna restricción única sobre la que apoyar un ON CONFLICT. Con esto,
-- seed/labor_rates_co.sql puede cerrar con
-- `on conflict (pais, vigente_desde) do nothing`, igual que holidays_2026.sql.
alter table labor_rates add constraint labor_rates_pais_vigente_desde_key
  unique (pais, vigente_desde);

-- ---------------------------------------------------------------------------
-- Hallazgo 11: las funciones security-definer de arranque quedaban ejecutables
-- por PUBLIC (y por tanto por `anon`), convirtiéndolas en un oráculo: cualquiera
-- sin autenticar podía preguntar "¿la organización <uuid> tiene cero miembros?"
-- o "¿la creé yo?" sobre UUIDs adivinados. Se revoca de public/anon y se concede
-- explícitamente a `authenticated`, que sí las necesita: ejecutar una función
-- dentro de una política requiere privilegio EXECUTE del usuario que consulta,
-- aunque la función sea security definer.
revoke execute on function organizacion_sin_miembros(uuid) from public;
revoke execute on function es_creador_de(uuid) from public;
grant execute on function organizacion_sin_miembros(uuid) to authenticated;
grant execute on function es_creador_de(uuid) to authenticated;

-- `anon` existe en Supabase real pero no necesariamente en un Postgres desnudo
-- (el arnés de pruebas con PGlite solo crea `authenticated`), así que se revoca
-- bajo guarda para que la migración corra en ambos.
do $$ begin
  if exists (select from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function organizacion_sin_miembros(uuid) from anon';
    execute 'revoke execute on function es_creador_de(uuid) from anon';
  end if;
end $$;
