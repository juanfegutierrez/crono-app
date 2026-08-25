# Autenticación móvil (Bearer token) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cerrar el hueco de autenticación que bloquea la futura app Android — dejar que `GET /api/me`, `GET /api/time-entries` y `POST /api/time-entries/marcar` acepten un JWT de Supabase por el header `Authorization: Bearer <token>`, además de (nunca en vez de) la sesión de cookies que ya usa la web.

**Architecture:** Un helper nuevo y aislado (`apps/web/lib/supabase/mobile.ts`) construye un cliente de Supabase a partir del token del header, sin tocar `crearClienteServidor()` ni ninguna de las ~15 rutas que ya lo usan solo con cookies. Cada una de las 3 rutas afectadas revisa primero si viene un token móvil; si no viene, cae exactamente al camino de cookies que ya tiene hoy — cero cambio de comportamiento para la web.

**Tech Stack:** Next.js Route Handlers, `@supabase/supabase-js` (cliente sin cookies), Vitest.

**Spec:** `docs/superpowers/specs/2026-08-25-crono-android-app-design-actualizacion.md`

## Global Constraints

- Nunca `service_role` — el cliente móvil usa la misma `anon key` que el cliente de cookies; RLS decide qué puede ver/escribir cada usuario en ambos casos.
- El camino de cookies existente no cambia de comportamiento en ningún caso — el token móvil es una alternativa, nunca un reemplazo.
- Solo estas 3 rutas ganan soporte de Bearer token: `GET /api/me`, `GET /api/time-entries`, `POST /api/time-entries/marcar`. Ninguna otra ruta se toca (el `PUT` de `/api/time-entries`, las rutas de `/api/organizations`, `/api/periods`, `/api/employees` siguen siendo solo-cookies — son rutas de owner/admin que la futura app Android no llama).

---

### Task 1: `crearClienteMovil`/`tokenMovilDe` y las 3 rutas afectadas

**Files:**
- Create: `apps/web/lib/supabase/mobile.ts`
- Modify: `apps/web/app/api/me/route.ts`
- Modify: `apps/web/app/api/time-entries/route.ts` (solo la función `GET`, `PUT` no cambia)
- Modify: `apps/web/app/api/time-entries/marcar/route.ts`
- Test: `apps/web/test/mobile-auth.test.ts`

**Interfaces:**
- Produces: `crearClienteMovil(token: string): SupabaseClient`, `tokenMovilDe(request: Request): string | null` — usados por las 3 rutas de este task; no hay otro consumidor todavía (la app Android, cuando exista, es quien realmente los ejercita en producción).

- [ ] **Step 1: Escribir las pruebas**

```typescript
// apps/web/test/mobile-auth.test.ts
import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario, clienteDeServicio } from './helpers';
import type { UsuarioDePrueba } from './helpers';

// Estas 3 rutas también soportan el camino de cookies — se deja el mock
// en su lugar (igual que el resto de la suite) aunque estas pruebas no lo
// usen, porque next/headers se resuelve al importar las rutas.
let cookieJar: { name: string; value: string }[] = [];
vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: () => {},
  }),
}));

const { GET: obtenerMe } = await import('../app/api/me/route');
const { GET: listarFichajes } = await import('../app/api/time-entries/route');
const { POST: marcar } = await import('../app/api/time-entries/marcar/route');

async function crearOrgConEmpleado() {
  const servicio = clienteDeServicio();
  const owner = await crearUsuarioDePrueba();
  const empleadoUsuario = await crearUsuarioDePrueba();
  const orgId = randomUUID();
  await servicio.from('organizations').insert({ id: orgId, nombre: 'Empresa con auth móvil' });
  await servicio.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
  const employeeId = randomUUID();
  await servicio.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada de prueba' });
  await servicio.from('memberships').insert({
    user_id: empleadoUsuario.id,
    org_id: orgId,
    rol: 'empleado',
    employee_id: employeeId,
  });
  return { owner, empleadoUsuario, orgId, employeeId };
}

async function tokenDe(usuario: UsuarioDePrueba): Promise<string> {
  const cliente = await clienteComoUsuario(usuario.email, usuario.password);
  const { data, error } = await cliente.auth.getSession();
  if (error || !data.session) {
    throw new Error(`No se pudo obtener el token de prueba: ${error?.message}`);
  }
  return data.session.access_token;
}

function peticionConBearer(url: string, token: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return new Request(url, { ...init, headers });
}

describe('Autenticación móvil (Bearer token)', () => {
  it('GET /api/me responde con las membresías correctas usando un Bearer token', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      const token = await tokenDe(empleadoUsuario);
      const respuesta = await obtenerMe(peticionConBearer('http://localhost/api/me', token));
      expect(respuesta.status).toBe(200);
      const datos = await respuesta.json();
      expect(datos.memberships).toHaveLength(1);
      expect(datos.memberships[0].org_id).toBe(orgId);
      expect(datos.memberships[0].rol).toBe('empleado');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('GET /api/time-entries lista los fichajes del mes usando un Bearer token', async () => {
    const { owner, empleadoUsuario, orgId, employeeId } = await crearOrgConEmpleado();
    try {
      const servicio = clienteDeServicio();
      await servicio.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-10',
        ingreso: '2026-08-10T07:00:00-05:00',
      });

      const token = await tokenDe(empleadoUsuario);
      const respuesta = await listarFichajes(
        peticionConBearer(`http://localhost/api/time-entries?orgId=${orgId}&mes=8&anio=2026`, token)
      );
      expect(respuesta.status).toBe(200);
      const datos = await respuesta.json();
      expect(datos.entries).toHaveLength(1);
      expect(datos.entries[0].fecha).toBe('2026-08-10');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('POST /api/time-entries/marcar marca la jornada usando un Bearer token', async () => {
    const { owner, empleadoUsuario, orgId, employeeId } = await crearOrgConEmpleado();
    try {
      const token = await tokenDe(empleadoUsuario);
      const respuesta = await marcar(
        peticionConBearer('http://localhost/api/time-entries/marcar', token, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ orgId, tipo: 'ingreso' }),
        })
      );
      expect(respuesta.status).toBe(200);
      const fila = await respuesta.json();
      expect(fila.employee_id).toBe(employeeId);
      expect(fila.ingreso).not.toBeNull();
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('un Bearer token inválido recibe 401 en las 3 rutas', async () => {
    const respuestaMe = await obtenerMe(peticionConBearer('http://localhost/api/me', 'token-invalido'));
    expect(respuestaMe.status).toBe(401);

    const respuestaListar = await listarFichajes(
      peticionConBearer('http://localhost/api/time-entries?orgId=x&mes=8&anio=2026', 'token-invalido')
    );
    expect(respuestaListar.status).toBe(401);

    const respuestaMarcar = await marcar(
      peticionConBearer('http://localhost/api/time-entries/marcar', 'token-invalido', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orgId: 'x', tipo: 'ingreso' }),
      })
    );
    expect(respuestaMarcar.status).toBe(401);
  });
});
```

- [ ] **Step 2: Correr las pruebas y confirmar que fallan porque el módulo no existe**

Run: `pnpm --filter @crono/web exec vitest run test/mobile-auth.test.ts`
Expected: FAIL — `Cannot find module '@/lib/supabase/mobile'` (o similar, según la ruta que intente importarse primero al cargar las rutas modificadas).

- [ ] **Step 3: Crear el helper**

```typescript
// apps/web/lib/supabase/mobile.ts
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Cliente de Supabase para las rutas que consume la app Android — nunca
 * cookies, siempre el JWT que el cliente ya obtuvo al iniciar sesión
 * (supabase-kt en Android). RLS decide qué puede ver/escribir, igual que
 * con el cliente de cookies — nunca service_role.
 */
export function crearClienteMovil(token: string): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    }
  );
}

/** Extrae el token del header Authorization: Bearer <token>, o null si no viene. */
export function tokenMovilDe(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length);
}
```

- [ ] **Step 4: Modificar `apps/web/app/api/me/route.ts`**

Cambiar:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';

export async function GET() {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }
```

por:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';
import { crearClienteMovil, tokenMovilDe } from '@/lib/supabase/mobile';

export async function GET(request: Request) {
  const tokenMovil = tokenMovilDe(request);
  const supabase = tokenMovil ? crearClienteMovil(tokenMovil) : await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = tokenMovil ? await supabase.auth.getUser(tokenMovil) : await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }
```

El resto de la función (la consulta a `memberships` y la respuesta) no cambia.

- [ ] **Step 5: Modificar `apps/web/app/api/time-entries/route.ts` (solo `GET`)**

Cambiar:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';
import { fechaColombiaDe } from '@/lib/colombia-fecha';

export async function GET(request: Request) {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }
```

por:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';
import { crearClienteMovil, tokenMovilDe } from '@/lib/supabase/mobile';
import { fechaColombiaDe } from '@/lib/colombia-fecha';

export async function GET(request: Request) {
  const tokenMovil = tokenMovilDe(request);
  const supabase = tokenMovil ? crearClienteMovil(tokenMovil) : await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = tokenMovil ? await supabase.auth.getUser(tokenMovil) : await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }
```

El resto de `GET` no cambia. La función `PUT` de este mismo archivo **no se toca** (sigue siendo solo-cookies; sigue empezando con `const supabase = await crearClienteServidor();` tal cual está hoy).

- [ ] **Step 6: Modificar `apps/web/app/api/time-entries/marcar/route.ts`**

Cambiar:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';
import { fechaHoyColombia } from '@/lib/colombia-fecha';
```

por:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';
import { crearClienteMovil, tokenMovilDe } from '@/lib/supabase/mobile';
import { fechaHoyColombia } from '@/lib/colombia-fecha';
```

y cambiar:

```typescript
export async function POST(request: Request) {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }
```

por:

```typescript
export async function POST(request: Request) {
  const tokenMovil = tokenMovilDe(request);
  const supabase = tokenMovil ? crearClienteMovil(tokenMovil) : await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = tokenMovil ? await supabase.auth.getUser(tokenMovil) : await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }
```

El resto de la función no cambia.

- [ ] **Step 7: Correr las pruebas y confirmar que pasan**

Run: `pnpm --filter @crono/web exec vitest run test/mobile-auth.test.ts`
Expected: PASS — 4 tests.

- [ ] **Step 8: Correr la suite completa afectada y typecheck**

Run: `pnpm --filter @crono/web exec vitest run test/mobile-auth.test.ts test/me.test.ts test/time-entries.test.ts test/time-entries-marcar.test.ts`
Expected: PASS — confirma que el camino de cookies existente (probado en `me.test.ts`, `time-entries.test.ts`, `time-entries-marcar.test.ts`) sigue funcionando exactamente igual tras el cambio.

Run: `pnpm -r typecheck`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add apps/web/lib/supabase/mobile.ts apps/web/app/api/me/route.ts apps/web/app/api/time-entries/route.ts apps/web/app/api/time-entries/marcar/route.ts apps/web/test/mobile-auth.test.ts
git commit -m "feat(web): soporte de Bearer token en /api/me, /api/time-entries y /marcar"
```

---

## Al terminar

Con esto, `apps/web` puede recibir llamadas autenticadas de un cliente nativo (Android) en las 3 rutas que el empleado necesita, sin tocar el camino de cookies que ya usa la web. La app Android en sí (proyecto Kotlin/Compose nuevo, `apps/android/`) es un plan aparte — ver `docs/superpowers/specs/2026-08-25-crono-android-app-design-actualizacion.md` §7.
