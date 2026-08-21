# supabase/

Esquema de base de datos multiempresa de Crono. Migraciones planas en
`migrations/`, dirigidas a Supabase — no a un Postgres 15+ cualquiera:
`0004` y `0007` referencian `auth.users` y todas las políticas RLS llaman a
`auth.uid()`, que solo existen donde el esquema `auth` de Supabase está
aprovisionado. Este entorno de desarrollo no tiene el CLI de Supabase ni
Docker instalados, así que las pruebas (`../test/`) corren contra
`@electric-sql/pglite`, una build real de Postgres en WASM (que emula lo
mínimo de `auth` que las políticas necesitan), no una simulación.

## Aplicar en un proyecto Supabase real

`supabase link` exige que exista `supabase/config.toml`, que este repo no
versiona, así que hay que correr `supabase init` una vez antes:

```bash
supabase init          # una sola vez: crea supabase/config.toml
supabase link --project-ref <ref>
```

Antes de `supabase db push`: el CLI real resuelve las migraciones por un
prefijo de timestamp de 14 dígitos (`YYYYMMDDHHMMSS_nombre.sql`), no por la
numeración `000N_nombre.sql` que usa este repo. Hay que renombrar los
archivos de `migrations/` a ese formato (conservando el orden) para manejar
el historial con el CLI; si no, aplícalos a mano con `psql` en orden.

```bash
supabase db push
psql "$DATABASE_URL" -f seed/holidays_2026.sql
psql "$DATABASE_URL" -f seed/labor_rates_co.sql
```

Los dos seeds son idempotentes (`on conflict ... do nothing`): reaplicarlos
no duplica filas.

## Correr las pruebas

```bash
pnpm --filter @crono/db-test test
```

## RLS

Cada tabla con `org_id` filtra por membresía real (`is_member_of`,
`has_role_in`), probado ejecutando consultas como el rol `authenticated`
(no como el rol que crea las tablas) — ver `../test/rls.test.ts`. El rol
de servicio (`service_role` en Supabase real) se salta RLS a propósito,
solo para los jobs de servidor; la API nunca debe usarlo en una ruta que
responde directamente a una petición de usuario.

## Datos sembrados y `packages/domain`

`seed/labor_rates_co.sql` y `seed/holidays_2026.sql` deben reproducir
exactamente `TASAS_COLOMBIA` y `FESTIVOS_COLOMBIA_2026` del paquete de
dominio — `../test/seed-consistency.test.ts` lo verifica fila por fila
contra el paquete real. Si cambias uno, cambia el otro y corre las
pruebas.
