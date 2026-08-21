# Esquema Supabase Multiempresa + RLS — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir el esquema de base de datos multiempresa de Crono como migraciones SQL versionadas, con políticas RLS reales (no cortocircuitadas por `service_role` como en el módulo actual de Fénix), y una batería de pruebas automatizadas que demuestran que el aislamiento entre organizaciones funciona de verdad.

**Architecture:** Migraciones SQL puras en `supabase/migrations/`, aplicables a cualquier proyecto Supabase/Postgres. Como este entorno de desarrollo no tiene Docker ni el CLI de Supabase instalados, las pruebas corren contra `@electric-sql/pglite` — una build de Postgres real en WASM, sin dependencias externas — que aplica las migraciones tal cual y ejecuta consultas bajo distintos roles/usuarios para probar RLS de verdad, no una simulación.

**Tech Stack:** SQL puro (Postgres 15+), `@electric-sql/pglite` + Vitest para las pruebas, pnpm.

**Spec:** `docs/superpowers/specs/2026-08-20-crono-android-app-design.md` — §5 "Modelo de datos" y "RLS real esta vez".

## Global Constraints

- Las migraciones son archivos `.sql` planos, sin depender del CLI de Supabase ni de Docker — se aplican tal cual cuando exista el proyecto Supabase real.
- RLS es el mecanismo de aplicación real, no un adorno: cada tabla con `org_id` tiene políticas que filtran por membresía, probadas ejecutando consultas como un rol no-superusuario (`authenticated`), nunca como el rol que crea las tablas.
- Toda tabla de negocio lleva `org_id` excepto las dos tablas globales (`holidays`, `labor_rates`), que son las mismas para cualquier organización de un país.
- Convención de nombres SQL: `snake_case`. El paquete `packages/domain` usa `camelCase` — el mapeo entre ambos es responsabilidad de la capa de API (siguiente plan), no de este.
- Los valores sembrados en `labor_rates` y `holidays` deben reproducir exactamente `TASAS_COLOMBIA` y `FESTIVOS_COLOMBIA_2026` de `packages/domain` — se prueba con una comparación fila por fila contra el paquete real, no de memoria, para no repetir el error de reglas duplicadas que ya le costó caro al módulo actual.

---

## Task 1: Scaffold de migraciones y arnés de pruebas con PGlite

**Files:**
- Create: `supabase/migrations/0001_extensions.sql`
- Create: `supabase/test/package.json`
- Create: `supabase/test/tsconfig.json`
- Create: `supabase/test/vitest.config.ts`
- Create: `supabase/test/helpers.ts`
- Test: `supabase/test/smoke.test.ts`
- Modify: `pnpm-workspace.yaml`

**Interfaces:**
- Consumes: nada.
- Produces: `crearBaseDePrueba(): Promise<PGlite>`, `comoUsuario(db, userId): Promise<void>`, `comoServicio(db): Promise<void>`, `crearUsuario(db): Promise<string>` — usados por todas las tareas siguientes.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `supabase/test/smoke.test.ts`:

```typescript
import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba } from './helpers';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;

afterEach(async () => {
  await db?.close();
});

describe('harness de pruebas', () => {
  it('aplica las migraciones y la extensión pgcrypto queda disponible', async () => {
    db = await crearBaseDePrueba();
    const resultado = await db.query<{ uuid: string }>('select gen_random_uuid() as uuid');
    expect(resultado.rows[0].uuid).toMatch(/^[0-9a-f-]{36}$/);
  });
});
```

- [ ] **Step 2: Verificar que falla**

No puede correr todavía — faltan los archivos de configuración y `helpers.ts`. Crearlos primero (siguientes pasos), luego:

Run: `pnpm --filter @crono/db-test test`
Expected: FAIL — `Cannot find module './helpers'` o error de configuración

- [ ] **Step 3: Crear los archivos de configuración**

`supabase/migrations/0001_extensions.sql`:

```sql
create extension if not exists pgcrypto;
```

`supabase/test/package.json`:

```json
{
  "name": "@crono/db-test",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@crono/domain": "workspace:*"
  },
  "devDependencies": {
    "@electric-sql/pglite": "^0.2.12",
    "typescript": "^5.9.0",
    "vitest": "^2.1.0"
  }
}
```

`supabase/test/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["."]
}
```

`supabase/test/vitest.config.ts`:

```typescript
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['*.test.ts'],
    testTimeout: 20000,
  },
});
```

Modificar `pnpm-workspace.yaml` para incluir el nuevo paquete:

```yaml
packages:
  - "packages/*"
  - "apps/web"
  - "supabase/test"
```

- [ ] **Step 4: Escribir la implementación**

Crear `supabase/test/helpers.ts`:

```typescript
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

/**
 * Crea una base de datos Postgres real (PGlite, WASM) con el esquema de
 * Crono aplicado. Emula lo mínimo del esquema `auth` de Supabase que las
 * políticas RLS necesitan: una tabla de usuarios y la función auth.uid(),
 * controlada por una variable de sesión que comoUsuario() activa.
 */
export async function crearBaseDePrueba(): Promise<PGlite> {
  const db = new PGlite();

  await db.exec(`
    create schema if not exists auth;
    create table auth.users (id uuid primary key default gen_random_uuid());
    create or replace function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('app.current_user_id', true), '')::uuid $$;
  `);

  const archivos = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const archivo of archivos) {
    const sql = readFileSync(path.join(MIGRATIONS_DIR, archivo), 'utf-8');
    await db.exec(sql);
  }

  // Rol no-superusuario sujeto a RLS, análogo al rol `authenticated` de
  // Supabase. Las tablas quedan de propiedad del rol por defecto de
  // PGlite (superusuario), así que consultar como `authenticated` sí
  // queda sujeto a las políticas — a diferencia del rol por defecto.
  await db.exec(`
    do $$ begin
      if not exists (select from pg_roles where rolname = 'authenticated') then
        create role authenticated nosuperuser noinherit;
      end if;
    end $$;
    grant usage on schema public to authenticated;
    grant usage on schema auth to authenticated;
    grant select, insert, update, delete on all tables in schema public to authenticated;
    grant execute on all functions in schema public to authenticated;
    grant execute on all functions in schema auth to authenticated;
  `);

  return db;
}

/** A partir de aquí, las consultas se ejecutan como este usuario autenticado (sujeto a RLS). */
export async function comoUsuario(db: PGlite, userId: string): Promise<void> {
  await db.exec(`set role authenticated`);
  await db.exec(`set app.current_user_id = '${userId}'`);
}

/** Vuelve al rol superusuario de PGlite — equivalente de prueba al service_role, que se salta RLS. */
export async function comoServicio(db: PGlite): Promise<void> {
  await db.exec(`reset role`);
  await db.exec(`reset app.current_user_id`);
}

export async function crearUsuario(db: PGlite): Promise<string> {
  await comoServicio(db);
  const resultado = await db.query<{ id: string }>(
    `insert into auth.users default values returning id`
  );
  return resultado.rows[0].id;
}
```

- [ ] **Step 5: Instalar dependencias y correr la prueba**

Run: `pnpm install` (desde la raíz)
Run: `pnpm --filter @crono/db-test test`
Expected: PASS — 1 prueba pasando

- [ ] **Step 6: Commit**

```bash
git add pnpm-workspace.yaml supabase/migrations/0001_extensions.sql supabase/test
git commit -m "chore(db): scaffold de migraciones y arnés de pruebas con PGlite"
```

---

## Task 2: Tablas núcleo — organizaciones, empleados, membresías

**Files:**
- Create: `supabase/migrations/0002_organizations.sql`
- Create: `supabase/migrations/0003_employees.sql`
- Create: `supabase/migrations/0004_memberships.sql`
- Test: `supabase/test/schema-core.test.ts`

**Interfaces:**
- Consumes: `crearBaseDePrueba`, `comoServicio`, `crearUsuario` (Task 1).
- Produces: las tablas `organizations`, `employees`, `memberships` — consumidas por todas las tareas siguientes.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `supabase/test/schema-core.test.ts`:

```typescript
import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio, crearUsuario } from './helpers';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;
afterEach(async () => {
  await db?.close();
});

describe('organizations, employees, memberships', () => {
  it('crea una organización, un empleado y una membresía enlazados correctamente', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const userId = await crearUsuario(db);

    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Clínica de prueba') returning id`
    );
    const orgId = org.rows[0].id;

    const empleado = await db.query<{ id: string }>(
      `insert into employees (org_id, nombre) values ($1, 'Carolina Villa') returning id`,
      [orgId]
    );

    await db.query(
      `insert into memberships (user_id, org_id, rol, employee_id) values ($1, $2, 'empleado', $3)`,
      [userId, orgId, empleado.rows[0].id]
    );

    const membresia = await db.query<{ rol: string }>(
      `select rol from memberships where user_id = $1 and org_id = $2`,
      [userId, orgId]
    );
    expect(membresia.rows[0]).toEqual({ rol: 'empleado' });
  });

  it('rechaza un empleado con org_id inexistente', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    await expect(
      db.query(`insert into employees (org_id, nombre) values (gen_random_uuid(), 'Fantasma')`)
    ).rejects.toThrow();
  });

  it('rechaza un rol de membresía fuera de owner/admin/empleado', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const userId = await crearUsuario(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    await expect(
      db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'superadmin')`, [
        userId,
        org.rows[0].id,
      ])
    ).rejects.toThrow();
  });

  it('rechaza una segunda membresía del mismo usuario en la misma organización', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const userId = await crearUsuario(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    const orgId = org.rows[0].id;
    await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
      userId,
      orgId,
    ]);
    await expect(
      db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'admin')`, [
        userId,
        orgId,
      ])
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/db-test test`
Expected: FAIL — `relation "organizations" does not exist`

- [ ] **Step 3: Escribir la implementación**

Crear `supabase/migrations/0002_organizations.sql`:

```sql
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
```

Crear `supabase/migrations/0003_employees.sql`:

```sql
create table employees (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  nombre text not null,
  documento text,
  email text,
  centro_costo text,
  fecha_ingreso date not null default current_date,
  fecha_retiro date,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create index employees_org_id_idx on employees(org_id);
```

Crear `supabase/migrations/0004_memberships.sql`:

```sql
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
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/db-test test`
Expected: PASS — 5 pruebas pasando (1 de Task 1 + 4 nuevas)

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/0002_organizations.sql supabase/migrations/0003_employees.sql supabase/migrations/0004_memberships.sql supabase/test/schema-core.test.ts
git commit -m "feat(db): tablas núcleo — organizations, employees, memberships"
```

---

## Task 3: Tablas de jornada — políticas laborales, marcas, periodos y resúmenes

**Files:**
- Create: `supabase/migrations/0005_work_policies.sql`
- Create: `supabase/migrations/0006_time_entries.sql`
- Create: `supabase/migrations/0007_periods.sql`
- Create: `supabase/migrations/0008_period_summaries.sql`
- Test: `supabase/test/schema-jornada.test.ts`

**Interfaces:**
- Consumes: `organizations`, `employees` (Task 2); `crearBaseDePrueba`, `comoServicio` (Task 1).
- Produces: las tablas `work_policies`, `time_entries`, `periods`, `period_summaries` — consumidas por Task 5 (RLS).

- [ ] **Step 1: Escribir la prueba que falla**

Crear `supabase/test/schema-jornada.test.ts`:

```typescript
import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio } from './helpers';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;
afterEach(async () => {
  await db?.close();
});

async function crearOrgYEmpleado(db: PGlite) {
  const org = await db.query<{ id: string }>(
    `insert into organizations (nombre) values ('Org') returning id`
  );
  const empleado = await db.query<{ id: string }>(
    `insert into employees (org_id, nombre) values ($1, 'Empleada') returning id`,
    [org.rows[0].id]
  );
  return { orgId: org.rows[0].id, employeeId: empleado.rows[0].id };
}

describe('work_policies, time_entries, periods, period_summaries', () => {
  it('crea una política laboral, una jornada, un periodo y su resumen encadenados', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const { orgId, employeeId } = await crearOrgYEmpleado(db);

    await db.query(
      `insert into work_policies (org_id, vigente_desde, dias_semana, valor_hora_ordinaria)
       values ($1, '2026-01-01', 6, 10000)`,
      [orgId]
    );

    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [orgId, employeeId]
    );

    const periodo = await db.query<{ id: string }>(
      `insert into periods (org_id, mes, anio) values ($1, 6, 2026) returning id`,
      [orgId]
    );

    await db.query(
      `insert into period_summaries (org_id, employee_id, period_id, cuota_horas, minutos, valor_pesos)
       values ($1, $2, $3, 176.00, '{}'::jsonb, '{}'::jsonb)`,
      [orgId, employeeId, periodo.rows[0].id]
    );

    const resumen = await db.query<{ cuota_horas: string }>(
      `select cuota_horas from period_summaries where employee_id = $1`,
      [employeeId]
    );
    expect(resumen.rows[0].cuota_horas).toBe('176.00');
  });

  it('rechaza dos jornadas del mismo empleado en la misma fecha', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const { orgId, employeeId } = await crearOrgYEmpleado(db);
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [orgId, employeeId]
    );
    await expect(
      db.query(
        `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
         values ($1, $2, '2026-06-15', '2026-06-15T08:00:00-05:00', '2026-06-15T16:00:00-05:00')`,
        [orgId, employeeId]
      )
    ).rejects.toThrow();
  });

  it('rechaza un mes fuera de 1-12 en periods', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    await expect(
      db.query(`insert into periods (org_id, mes, anio) values ($1, 13, 2026)`, [org.rows[0].id])
    ).rejects.toThrow();
  });

  it('rechaza un periodo duplicado (misma org, mes y año)', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    const orgId = org.rows[0].id;
    await db.query(`insert into periods (org_id, mes, anio) values ($1, 6, 2026)`, [orgId]);
    await expect(
      db.query(`insert into periods (org_id, mes, anio) values ($1, 6, 2026)`, [orgId])
    ).rejects.toThrow();
  });

  it('rechaza un estado de time_entries fuera de borrador/enviado/aprobado', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const { orgId, employeeId } = await crearOrgYEmpleado(db);
    await expect(
      db.query(
        `insert into time_entries (org_id, employee_id, fecha, ingreso, salida, estado)
         values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00', 'archivado')`,
        [orgId, employeeId]
      )
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/db-test test`
Expected: FAIL — `relation "work_policies" does not exist`

- [ ] **Step 3: Escribir la implementación**

Crear `supabase/migrations/0005_work_policies.sql`:

```sql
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
```

Crear `supabase/migrations/0006_time_entries.sql`:

```sql
create table time_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  fecha date not null,
  ingreso timestamptz,
  salida_almuerzo timestamptz,
  regreso_almuerzo timestamptz,
  salida timestamptz,
  origen text not null default 'web' check (origen in ('web', 'movil', 'import')),
  estado text not null default 'borrador' check (estado in ('borrador', 'enviado', 'aprobado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, fecha)
);

create index time_entries_org_id_idx on time_entries(org_id);
create index time_entries_employee_fecha_idx on time_entries(employee_id, fecha);
```

Crear `supabase/migrations/0007_periods.sql`:

```sql
create table periods (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  mes smallint not null check (mes between 1 and 12),
  anio smallint not null check (anio between 2020 and 2100),
  estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  cerrado_por uuid references auth.users(id),
  cerrado_en timestamptz,
  unique (org_id, mes, anio)
);

create index periods_org_id_idx on periods(org_id);
```

Crear `supabase/migrations/0008_period_summaries.sql`:

```sql
create table period_summaries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  period_id uuid not null references periods(id) on delete cascade,
  cuota_horas numeric(6,2) not null,
  minutos jsonb not null,
  valor_pesos jsonb not null,
  created_at timestamptz not null default now(),
  unique (employee_id, period_id)
);

create index period_summaries_org_id_idx on period_summaries(org_id);
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/db-test test`
Expected: PASS — 10 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/0005_work_policies.sql supabase/migrations/0006_time_entries.sql supabase/migrations/0007_periods.sql supabase/migrations/0008_period_summaries.sql supabase/test/schema-jornada.test.ts
git commit -m "feat(db): tablas de jornada — work_policies, time_entries, periods, period_summaries"
```

---

## Task 4: Tablas globales y de soporte — bitácora, festivos, tasas laborales, suscripciones

**Files:**
- Create: `supabase/migrations/0009_audit_log.sql`
- Create: `supabase/migrations/0010_holidays.sql`
- Create: `supabase/migrations/0011_labor_rates.sql`
- Create: `supabase/migrations/0012_subscriptions.sql`
- Test: `supabase/test/schema-soporte.test.ts`

**Interfaces:**
- Consumes: `organizations` (Task 2); `crearBaseDePrueba`, `comoServicio` (Task 1).
- Produces: las tablas `audit_log`, `holidays`, `labor_rates`, `subscriptions` — `holidays` y `labor_rates` son globales (sin `org_id`), consumidas por Task 5 (RLS) y Task 6 (datos sembrados).

- [ ] **Step 1: Escribir la prueba que falla**

Crear `supabase/test/schema-soporte.test.ts`:

```typescript
import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio } from './helpers';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;
afterEach(async () => {
  await db?.close();
});

describe('audit_log, holidays, labor_rates, subscriptions', () => {
  it('registra una entrada de bitácora con antes/después en JSON', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    await db.query(
      `insert into audit_log (org_id, entidad, entidad_id, antes, despues)
       values ($1, 'time_entries', gen_random_uuid(), '{"salida":"16:00"}'::jsonb, '{"salida":"18:00"}'::jsonb)`,
      [org.rows[0].id]
    );
    const filas = await db.query<{ entidad: string }>('select entidad from audit_log');
    expect(filas.rows[0].entidad).toBe('time_entries');
  });

  it('rechaza dos festivos con la misma fecha y país', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    await db.query(`insert into holidays (pais, fecha, nombre) values ('CO', '2026-01-01', 'Año Nuevo')`);
    await expect(
      db.query(`insert into holidays (pais, fecha, nombre) values ('CO', '2026-01-01', 'Duplicado')`)
    ).rejects.toThrow();
  });

  it('guarda una tasa laboral con precisión de 4 decimales', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    await db.query(
      `insert into labor_rates (pais, vigente_desde, hora_nocturna_inicio, hora_nocturna_fin,
         recargo_nocturno_pct, extra_diurna_pct, extra_nocturna_pct, recargo_dominical_festivo_pct,
         extra_dominical_diurna_pct, extra_dominical_nocturna_pct, recargo_nocturno_dominical_pct,
         horas_semana_legal)
       values ('CO', '2026-07-15', '19:00', '06:00', 0.35, 0.25, 0.75, 0.90, 1.15, 1.65, 1.25, 42)`
    );
    const fila = await db.query<{ recargo_nocturno_pct: string }>(
      `select recargo_nocturno_pct from labor_rates`
    );
    expect(Number(fila.rows[0].recargo_nocturno_pct)).toBe(0.35);
  });

  it('rechaza una segunda suscripción para la misma organización', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    const orgId = org.rows[0].id;
    await db.query(`insert into subscriptions (org_id) values ($1)`, [orgId]);
    await expect(db.query(`insert into subscriptions (org_id) values ($1)`, [orgId])).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/db-test test`
Expected: FAIL — `relation "audit_log" does not exist`

- [ ] **Step 3: Escribir la implementación**

Crear `supabase/migrations/0009_audit_log.sql`:

```sql
create table audit_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  entidad text not null,
  entidad_id uuid not null,
  antes jsonb,
  despues jsonb,
  actor uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index audit_log_org_id_idx on audit_log(org_id);
```

Crear `supabase/migrations/0010_holidays.sql`:

```sql
create table holidays (
  pais text not null,
  fecha date not null,
  nombre text not null,
  primary key (pais, fecha)
);
```

Crear `supabase/migrations/0011_labor_rates.sql`:

```sql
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
```

Crear `supabase/migrations/0012_subscriptions.sql`:

```sql
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade unique,
  plan text not null default 'trial',
  asientos int not null default 5,
  estado text not null default 'trial' check (estado in ('trial', 'activa', 'vencida', 'cancelada')),
  proveedor_pago text,
  created_at timestamptz not null default now()
);
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/db-test test`
Expected: PASS — 14 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/0009_audit_log.sql supabase/migrations/0010_holidays.sql supabase/migrations/0011_labor_rates.sql supabase/migrations/0012_subscriptions.sql supabase/test/schema-soporte.test.ts
git commit -m "feat(db): tablas de soporte — audit_log, holidays, labor_rates, subscriptions"
```

---

## Task 5: RLS real — funciones auxiliares, políticas y pruebas de aislamiento

**Files:**
- Create: `supabase/migrations/0013_rls.sql`
- Test: `supabase/test/rls.test.ts`

**Interfaces:**
- Consumes: todas las tablas de Tasks 2-4; `crearBaseDePrueba`, `comoUsuario`, `comoServicio`, `crearUsuario` (Task 1).
- Produces: `is_member_of(org uuid) returns boolean`, `has_role_in(org uuid, roles text[]) returns boolean`, `employee_id_propio(org uuid) returns uuid`, y las políticas RLS de cada tabla — es el cierre del hallazgo de mayor riesgo del spec original ("las políticas RLS existen pero `service_role` las cortocircuita").

**Este es el corazón del plan.** Las pruebas deben demostrar aislamiento real ejecutando consultas como el rol `authenticated` (Task 1), nunca como el rol de servicio.

- [ ] **Step 1: Escribir las pruebas que fallan**

Crear `supabase/test/rls.test.ts`:

```typescript
import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio, comoUsuario, crearUsuario } from './helpers';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;
afterEach(async () => {
  await db?.close();
});

interface Escenario {
  orgA: string;
  orgB: string;
  ownerA: string;
  empleadoAUserId: string;
  empleadoIdA: string;
  ownerB: string;
}

async function construirEscenario(db: PGlite): Promise<Escenario> {
  await comoServicio(db);
  const ownerA = await crearUsuario(db);
  const empleadoAUserId = await crearUsuario(db);
  const ownerB = await crearUsuario(db);

  const orgA = (
    await db.query<{ id: string }>(`insert into organizations (nombre) values ('Org A') returning id`)
  ).rows[0].id;
  const orgB = (
    await db.query<{ id: string }>(`insert into organizations (nombre) values ('Org B') returning id`)
  ).rows[0].id;

  const empleadoIdA = (
    await db.query<{ id: string }>(
      `insert into employees (org_id, nombre) values ($1, 'Empleada de A') returning id`,
      [orgA]
    )
  ).rows[0].id;

  await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [ownerA, orgA]);
  await db.query(
    `insert into memberships (user_id, org_id, rol, employee_id) values ($1, $2, 'empleado', $3)`,
    [empleadoAUserId, orgA, empleadoIdA]
  );
  await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [ownerB, orgB]);

  return { orgA, orgB, ownerA, empleadoAUserId, empleadoIdA, ownerB };
}

describe('aislamiento entre organizaciones', () => {
  it('el owner de una organización no ve las organizaciones de otra', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoUsuario(db, e.ownerA);
    const visibles = await db.query<{ id: string }>('select id from organizations');
    expect(visibles.rows.map((r) => r.id)).toEqual([e.orgA]);
  });

  it('el owner de una organización no ve empleados de otra', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(`insert into employees (org_id, nombre) values ($1, 'Empleado de B')`, [e.orgB]);

    await comoUsuario(db, e.ownerB);
    const visibles = await db.query<{ nombre: string }>('select nombre from employees');
    expect(visibles.rows.map((r) => r.nombre)).toEqual(['Empleado de B']);
  });

  it('un empleado no puede leer las jornadas de otro empleado de la misma organización', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    const otroEmpleado = (
      await db.query<{ id: string }>(
        `insert into employees (org_id, nombre) values ($1, 'Otra empleada') returning id`,
        [e.orgA]
      )
    ).rows[0].id;
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, otroEmpleado]
    );
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, e.empleadoIdA]
    );

    await comoUsuario(db, e.empleadoAUserId);
    const visibles = await db.query<{ employee_id: string }>('select employee_id from time_entries');
    expect(visibles.rows.map((r) => r.employee_id)).toEqual([e.empleadoIdA]);
  });

  it('el owner sí ve las jornadas de todos los empleados de su organización', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, e.empleadoIdA]
    );

    await comoUsuario(db, e.ownerA);
    const visibles = await db.query('select employee_id from time_entries');
    expect(visibles.rows).toHaveLength(1);
  });

  it('un empleado no puede editar una jornada ya aprobada', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    const entrada = (
      await db.query<{ id: string }>(
        `insert into time_entries (org_id, employee_id, fecha, ingreso, salida, estado)
         values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00', 'aprobado')
         returning id`,
        [e.orgA, e.empleadoIdA]
      )
    ).rows[0].id;

    await comoUsuario(db, e.empleadoAUserId);
    const resultado = await db.query(
      `update time_entries set salida = '2026-06-15T18:00:00-05:00' where id = $1 returning id`,
      [entrada]
    );
    // RLS no lanza error: la fila simplemente no aparece para el UPDATE.
    expect(resultado.rows).toHaveLength(0);
  });

  it('un empleado no puede crear su propia membresía de owner (escalar privilegio)', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoUsuario(db, e.empleadoAUserId);
    await expect(
      db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
        e.empleadoAUserId,
        e.orgA,
      ])
    ).rejects.toThrow();
  });

  it('el rol de servicio (superusuario de prueba) sigue viendo todo, para los jobs de servidor', async () => {
    db = await crearBaseDePrueba();
    await construirEscenario(db);
    await comoServicio(db);
    const todas = await db.query('select id from organizations');
    expect(todas.rows).toHaveLength(2);
  });

  it('holidays y labor_rates son legibles por cualquier usuario autenticado, sin importar su organización', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(`insert into holidays (pais, fecha, nombre) values ('CO', '2026-01-01', 'Año Nuevo')`);

    await comoUsuario(db, e.empleadoAUserId);
    const festivos = await db.query('select nombre from holidays');
    expect(festivos.rows).toHaveLength(1);
  });
});

describe('arranque: registro propio de una organización nueva', () => {
  it('un usuario recién registrado puede crear su organización y convertirse en su primer owner', async () => {
    db = await crearBaseDePrueba();
    const nuevoUsuario = await crearUsuario(db);

    await comoUsuario(db, nuevoUsuario);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Mi empresa nueva') returning id`
    );
    const orgId = org.rows[0].id;

    await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
      nuevoUsuario,
      orgId,
    ]);

    const membresia = await db.query<{ rol: string }>(
      `select rol from memberships where org_id = $1 and user_id = $2`,
      [orgId, nuevoUsuario]
    );
    expect(membresia.rows[0].rol).toBe('owner');
  });

  it('nadie puede autodeclararse owner de una organización que ya tiene un owner', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    const intruso = await crearUsuario(db);

    await comoUsuario(db, intruso);
    await expect(
      db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
        intruso,
        e.orgA,
      ])
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @crono/db-test test`
Expected: FAIL — todas las consultas devuelven cero filas o error, porque las tablas no tienen RLS habilitada todavía (sin políticas, con RLS apagada, el rol `authenticated` vería todo o nada según los GRANT — las pruebas de aislamiento fallan porque no hay aislamiento)

- [ ] **Step 3: Escribir la implementación**

Crear `supabase/migrations/0013_rls.sql`:

```sql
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

-- organizations
alter table organizations enable row level security;
create policy organizations_select on organizations for select using (is_member_of(id));
create policy organizations_update on organizations for update using (has_role_in(id, array['owner']));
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
create policy memberships_write on memberships for all
  using (has_role_in(org_id, array['owner']))
  with check (has_role_in(org_id, array['owner']));
-- Arranque: un usuario puede insertar SU PROPIA membresía como owner solo
-- si la organización todavía no tiene ninguna membresía — es decir, solo
-- para convertirse en el primer owner de una organización recién creada
-- (organizations_insert, arriba). Una vez existe un owner, esta condición
-- es falsa para cualquiera y memberships_write manda.
create policy memberships_insert_self_owner on memberships for insert to authenticated
  with check (
    user_id = auth.uid()
    and rol = 'owner'
    and not exists (select 1 from memberships m2 where m2.org_id = memberships.org_id)
  );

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
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/db-test test`
Expected: PASS — 24 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/0013_rls.sql supabase/test/rls.test.ts
git commit -m "feat(db): RLS real por organización — funciones auxiliares, políticas y pruebas de aislamiento"
```

---

## Task 6: Datos sembrados — festivos y tasas laborales, verificados contra `packages/domain`

**Files:**
- Create: `supabase/seed/holidays_2026.sql`
- Create: `supabase/seed/labor_rates_co.sql`
- Test: `supabase/test/seed-consistency.test.ts`
- Create: `supabase/README.md`

**Interfaces:**
- Consumes: `holidays`, `labor_rates` (Task 4); `TASAS_COLOMBIA`, `FESTIVOS_COLOMBIA_2026` de `@crono/domain` (paquete ya construido en el plan anterior).
- Produces: los datos sembrados que un proyecto Supabase real cargaría al arrancar, y la prueba que garantiza que nunca se desincronizan de `packages/domain` — cierra el riesgo explícito del spec de reglas duplicadas en más de un lugar.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `supabase/test/seed-consistency.test.ts`:

```typescript
import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio } from './helpers';
import { TASAS_COLOMBIA, FESTIVOS_COLOMBIA_2026 } from '@crono/domain';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let db: PGlite;
afterEach(async () => {
  await db?.close();
});

describe('los datos sembrados coinciden exactamente con packages/domain', () => {
  it('labor_rates sembrada reproduce TASAS_COLOMBIA fila por fila', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const sql = readFileSync(path.resolve(__dirname, '../seed/labor_rates_co.sql'), 'utf-8');
    await db.exec(sql);

    const filas = await db.query<{
      vigente_desde: string;
      vigente_hasta: string | null;
      hora_nocturna_inicio: string;
      hora_nocturna_fin: string;
      recargo_nocturno_pct: number;
      extra_diurna_pct: number;
      extra_nocturna_pct: number;
      recargo_dominical_festivo_pct: number;
      extra_dominical_diurna_pct: number;
      extra_dominical_nocturna_pct: number;
      recargo_nocturno_dominical_pct: number;
      horas_semana_legal: number;
    }>(
      `select vigente_desde, vigente_hasta, hora_nocturna_inicio, hora_nocturna_fin,
              recargo_nocturno_pct::float8, extra_diurna_pct::float8, extra_nocturna_pct::float8,
              recargo_dominical_festivo_pct::float8, extra_dominical_diurna_pct::float8,
              extra_dominical_nocturna_pct::float8, recargo_nocturno_dominical_pct::float8,
              horas_semana_legal::float8
       from labor_rates order by vigente_desde`
    );

    expect(filas.rows).toHaveLength(TASAS_COLOMBIA.length);
    TASAS_COLOMBIA.forEach((esperada, i) => {
      const real = filas.rows[i];
      expect(real.vigente_desde).toBe(esperada.vigenteDesde);
      expect(real.vigente_hasta).toBe(esperada.vigenteHasta);
      expect(real.hora_nocturna_inicio.slice(0, 5)).toBe(esperada.horaNocturnaInicio);
      expect(real.hora_nocturna_fin.slice(0, 5)).toBe(esperada.horaNocturnaFin);
      expect(real.recargo_nocturno_pct).toBeCloseTo(esperada.recargoNocturnoPct, 6);
      expect(real.extra_diurna_pct).toBeCloseTo(esperada.extraDiurnaPct, 6);
      expect(real.extra_nocturna_pct).toBeCloseTo(esperada.extraNocturnaPct, 6);
      expect(real.recargo_dominical_festivo_pct).toBeCloseTo(esperada.recargoDominicalFestivoPct, 6);
      expect(real.extra_dominical_diurna_pct).toBeCloseTo(esperada.extraDominicalDiurnaPct, 6);
      expect(real.extra_dominical_nocturna_pct).toBeCloseTo(esperada.extraDominicalNocturnaPct, 6);
      expect(real.recargo_nocturno_dominical_pct).toBeCloseTo(esperada.recargoNocturnoDominicalPct, 6);
      expect(real.horas_semana_legal).toBeCloseTo(esperada.horasSemanaLegal, 6);
    });
  });

  it('holidays sembrada reproduce FESTIVOS_COLOMBIA_2026 fila por fila', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const sql = readFileSync(path.resolve(__dirname, '../seed/holidays_2026.sql'), 'utf-8');
    await db.exec(sql);

    const filas = await db.query<{ fecha: string; nombre: string }>(
      `select fecha, nombre from holidays where pais = 'CO' order by fecha`
    );
    expect(filas.rows).toHaveLength(FESTIVOS_COLOMBIA_2026.length);
    FESTIVOS_COLOMBIA_2026.forEach((esperado, i) => {
      expect(filas.rows[i].fecha).toBe(esperado.fecha);
      expect(filas.rows[i].nombre).toBe(esperado.nombre);
    });
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/db-test test`
Expected: FAIL — `ENOENT` al leer `supabase/seed/labor_rates_co.sql` (todavía no existe)

- [ ] **Step 3: Escribir la implementación**

Crear `supabase/seed/holidays_2026.sql`:

```sql
insert into holidays (pais, fecha, nombre) values
  ('CO', '2026-01-01', 'Año Nuevo'),
  ('CO', '2026-01-12', 'Reyes Magos'),
  ('CO', '2026-03-23', 'San José'),
  ('CO', '2026-04-02', 'Jueves Santo'),
  ('CO', '2026-04-03', 'Viernes Santo'),
  ('CO', '2026-05-01', 'Día del Trabajo'),
  ('CO', '2026-05-18', 'Ascensión del Señor'),
  ('CO', '2026-06-08', 'Corpus Christi'),
  ('CO', '2026-06-15', 'Sagrado Corazón'),
  ('CO', '2026-06-29', 'San Pedro y San Pablo'),
  ('CO', '2026-07-13', 'Virgen de Chiquinquirá'),
  ('CO', '2026-07-20', 'Independencia de Colombia'),
  ('CO', '2026-08-07', 'Batalla de Boyacá'),
  ('CO', '2026-08-17', 'Asunción de la Virgen'),
  ('CO', '2026-10-12', 'Día de la Raza'),
  ('CO', '2026-11-02', 'Todos los Santos'),
  ('CO', '2026-11-16', 'Independencia de Cartagena'),
  ('CO', '2026-12-08', 'Inmaculada Concepción'),
  ('CO', '2026-12-25', 'Navidad')
on conflict (pais, fecha) do nothing;
```

Crear `supabase/seed/labor_rates_co.sql`:

```sql
insert into labor_rates (
  pais, vigente_desde, vigente_hasta, hora_nocturna_inicio, hora_nocturna_fin,
  recargo_nocturno_pct, extra_diurna_pct, extra_nocturna_pct, recargo_dominical_festivo_pct,
  extra_dominical_diurna_pct, extra_dominical_nocturna_pct, recargo_nocturno_dominical_pct,
  horas_semana_legal
) values
  ('CO', '2000-01-01', '2025-06-30', '21:00', '06:00', 0.35, 0.25, 0.75, 0.75, 1.00, 1.50, 1.10, 44),
  ('CO', '2025-07-01', '2025-12-24', '21:00', '06:00', 0.35, 0.25, 0.75, 0.80, 1.05, 1.55, 1.15, 44),
  ('CO', '2025-12-25', '2026-06-30', '19:00', '06:00', 0.35, 0.25, 0.75, 0.80, 1.05, 1.55, 1.15, 44),
  ('CO', '2026-07-01', '2026-07-14', '19:00', '06:00', 0.35, 0.25, 0.75, 0.90, 1.15, 1.65, 1.25, 44),
  ('CO', '2026-07-15', '2027-06-30', '19:00', '06:00', 0.35, 0.25, 0.75, 0.90, 1.15, 1.65, 1.25, 42),
  ('CO', '2027-07-01', null, '19:00', '06:00', 0.35, 0.25, 0.75, 1.00, 1.25, 1.75, 1.35, 42);
```

Crear `supabase/README.md`:

```markdown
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
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/db-test test`
Expected: PASS — 26 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add supabase/seed supabase/test/seed-consistency.test.ts supabase/README.md
git commit -m "feat(db): datos sembrados de festivos y tasas laborales, verificados contra packages/domain"
```

---

## Al terminar

Con esto, `supabase/` tiene un esquema multiempresa completo, con RLS real (no cortocircuitada) probada con Postgres de verdad, y datos sembrados que no pueden desincronizarse de `packages/domain` sin que una prueba lo detecte. El siguiente plan (fuera del alcance de este documento) construye `apps/web` — las rutas de Next.js que exponen este esquema y el motor de dominio como API — y puede escribirse con las tablas, columnas y políticas reales ya fijadas aquí, no adivinadas.
