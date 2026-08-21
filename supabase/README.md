# supabase/

Esquema de base de datos multiempresa de Crono. Migraciones planas en
`migrations/`, aplicables a cualquier proyecto Supabase/Postgres 15+ — este
entorno de desarrollo no tiene el CLI de Supabase ni Docker instalados, así
que las pruebas (`../test/`) corren contra `@electric-sql/pglite`, una build
real de Postgres en WASM, no una simulación.

## Aplicar en un proyecto Supabase real

```bash
supabase link --project-ref <ref>
supabase db push
psql "$DATABASE_URL" -f seed/holidays_2026.sql
psql "$DATABASE_URL" -f seed/labor_rates_co.sql
```

(O renombrar los archivos de `migrations/` al formato de timestamp que
espera `supabase db push` si se prefiere manejar el historial con el CLI
en vez de aplicarlos a mano.)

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
