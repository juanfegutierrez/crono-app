# supabase/

Esquema de base de datos multiempresa de Crono. Migraciones planas en
`migrations/`, dirigidas a Supabase — no a un Postgres 15+ cualquiera:
`20260821090004_memberships.sql` y `20260821090007_periods.sql` referencian
`auth.users`, y todas las políticas RLS llaman a `auth.uid()`, que solo
existen donde el esquema `auth` de Supabase está aprovisionado. El CLI de
Supabase sí se usa en este repo (vía `npx supabase`, ver abajo) para
desplegar contra el proyecto real, pero las pruebas (`../test/`) no
necesitan Docker ni un Postgres local: corren contra `@electric-sql/pglite`,
una build real de Postgres en WASM (que emula lo mínimo de `auth` que las
políticas necesitan), no una simulación.

## Aplicar en un proyecto Supabase real

`supabase/config.toml` ya está versionado en este repo, así que basta con
enlazar:

```bash
supabase link --project-ref <ref>
```

(Un repo nuevo, sin `config.toml`, necesitaría un `supabase init` una sola
vez antes del `link`. Aquí ya está hecho.)

Los archivos de `migrations/` ya usan el prefijo de timestamp de 14 dígitos
(`YYYYMMDDHHMMSS_nombre.sql`) que el CLI real espera para resolver el
historial, así que `supabase db push` los toma directo, en orden:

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
