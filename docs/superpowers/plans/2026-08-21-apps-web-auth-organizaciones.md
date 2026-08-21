# apps/web — Esqueleto de Next.js: autenticación y organizaciones — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir `apps/web`, la aplicación Next.js que expone la primera mitad del "esqueleto caminante" del spec: un usuario se autentica, crea su organización y se convierte en su primer owner — usando el esquema y las políticas RLS ya construidas y probadas en producción real (proyecto Supabase `crono`, ref `ibpmvipsnvjttjbxfklm`).

**Architecture:** Next.js (App Router) con Route Handlers delgados: cada uno verifica la sesión vía `@supabase/ssr`, deja que RLS decida qué puede hacer ese usuario, y nunca usa `service_role` en una ruta que responde directo a una petición de usuario (la única excepción es el arnés de pruebas, que necesita crear/borrar usuarios de prueba). Las rutas son orquestación pura — no hay lógica de negocio propia que valga la pena simular con mocks — así que las pruebas de integración pegan contra el proyecto Supabase real con `@supabase/supabase-js`, ejercitando exactamente el mismo camino (cliente autenticado → tabla → política RLS) que las rutas usan por dentro. La app en sí (arrancada con el servidor de desarrollo) se verifica a mano al final, con la skill `run`.

**Tech Stack:** Next.js 16 (App Router, TypeScript estricto), `@supabase/ssr` (cliente con sesión por cookies) + `@supabase/supabase-js` (arnés de pruebas), Vitest, pnpm.

**Spec:** `docs/superpowers/specs/2026-08-20-crono-android-app-design.md` — §5 "Autenticación y flujo Android" (mismo principio para la web: nunca lectura/escritura directa a Postgres sin pasar por la sesión del usuario) y "RLS real esta vez".

## Global Constraints

- TypeScript estricto (`"strict": true`).
- Las rutas de API nunca instancian un cliente `service_role` para responder a una petición de usuario — sesión del usuario + RLS, siempre. `service_role` queda reservado para el arnés de pruebas (crear/borrar usuarios) y, más adelante, jobs de servidor reales.
- Variables de entorno: `apps/web/.env.local` (nunca en git) trae tanto las variantes `NEXT_PUBLIC_*` (para el cliente de navegador) como las planas `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` (para el servidor y el arnés de pruebas) — evita tener dos archivos de credenciales desincronizados.
- Creación de organización: igual patrón que fijamos al corregir el hueco de seguridad en el plan de RLS — el `id` de la organización se genera en el cliente (`randomUUID()`), nunca se depende de `RETURNING id`, porque en el instante del INSERT todavía no existe la membresía que haría visible esa fila bajo RLS.
- pnpm como gestor de paquetes; `apps/web` se agrega al workspace en `pnpm-workspace.yaml` (ya estaba listado ahí desde el plan del esquema, solo falta que el directorio exista con contenido real).

---

## Task 1: Scaffold de la app Next.js

**Files:**
- Create: `apps/web/package.json`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/next.config.ts`
- Create: `apps/web/next-env.d.ts`
- Create: `apps/web/app/layout.tsx`
- Create: `apps/web/app/page.tsx`
- Create: `apps/web/.env.local` (con las credenciales reales — ver Step 3, nunca se commitea)
- Modify: `apps/web/.gitignore`

**Interfaces:**
- Consumes: nada.
- Produces: la app compilable de Next.js — base sobre la que corren todas las tareas siguientes.

- [ ] **Step 1: Crear los archivos de configuración**

`apps/web/package.json`:

```json
{
  "name": "@crono/web",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "@crono/domain": "workspace:*",
    "@supabase/ssr": "^0.12.4",
    "@supabase/supabase-js": "^2.112.3",
    "next": "^16.3.2",
    "react": "^18.3.1",
    "react-dom": "^18.3.1"
  },
  "devDependencies": {
    "@types/node": "^20.14.9",
    "@types/react": "^18.3.3",
    "@types/react-dom": "^18.3.0",
    "typescript": "^5.9.0",
    "vitest": "^2.1.0"
  }
}
```

`apps/web/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2017",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

`apps/web/next.config.ts`:

```typescript
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {};

export default nextConfig;
```

`apps/web/next-env.d.ts`:

```typescript
/// <reference types="next" />
/// <reference types="next/image-types/global" />

// NOTE: This file should not be edited
// see https://nextjs.org/docs/app/api-reference/config/typescript for more information.
```

`apps/web/app/layout.tsx`:

```tsx
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
```

`apps/web/app/page.tsx`:

```tsx
export default function Home() {
  return (
    <main>
      <h1>Crono</h1>
    </main>
  );
}
```

`apps/web/.gitignore`:

```
.next/
next-env.d.ts
```

(`next-env.d.ts` se regenera solo en cada `next dev`/`next build` — se crea aquí como contenido inicial para que el typecheck de este task funcione antes del primer `dev`, pero no se versiona.)

- [ ] **Step 2: Ajustar `.gitignore` raíz y `pnpm-workspace.yaml`**

`pnpm-workspace.yaml` ya lista `apps/web` desde el plan del esquema — verificar que la línea sigue ahí, no hace falta tocarla.

Agregar a la lista de exclusiones del `.gitignore` de la raíz (`C:\Users\juanf\Projects\crono-app\.gitignore`), junto a las que ya existen:

```
# Next.js
.next/
```

- [ ] **Step 3: Crear `apps/web/.env.local` con las credenciales reales**

Este archivo **no se versiona** (cubierto por `.gitignore` raíz, que ya excluye `.env.local`). Copiar los valores reales desde el `.env` de la raíz del repo (ya contiene `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` del proyecto real `crono`):

```
NEXT_PUBLIC_SUPABASE_URL=<mismo valor que SUPABASE_URL en el .env raíz>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<mismo valor que SUPABASE_ANON_KEY en el .env raíz>
SUPABASE_URL=<mismo valor que SUPABASE_URL en el .env raíz>
SUPABASE_ANON_KEY=<mismo valor que SUPABASE_ANON_KEY en el .env raíz>
SUPABASE_SERVICE_ROLE_KEY=<mismo valor que SUPABASE_SERVICE_ROLE_KEY en el .env raíz>
```

Las variantes `NEXT_PUBLIC_*` las lee el cliente de navegador (Task 2); las planas las usa el cliente de servidor y, sobre todo, el arnés de pruebas de integración (Task 3), que nunca debe depender de que algo con prefijo `NEXT_PUBLIC_` llegue al proceso de Vitest (Vitest no aplica el inlining de Next.js).

- [ ] **Step 4: Instalar dependencias y verificar que compila**

Run: `pnpm install` (desde la raíz)
Run: `pnpm --filter @crono/web run build`
Expected: build exitoso (compila y tipa sin errores), termina con `✓ Compiled successfully`

- [ ] **Step 5: Commit**

```bash
git add pnpm-workspace.yaml .gitignore apps/web/package.json apps/web/tsconfig.json apps/web/next.config.ts apps/web/next-env.d.ts apps/web/app apps/web/.gitignore
git commit -m "chore(web): scaffold de la app Next.js"
```

(`apps/web/.env.local` nunca se agrega — queda fuera de git a propósito.)

---

## Task 2: Clientes de Supabase (navegador, servidor) y middleware de sesión

**Files:**
- Create: `apps/web/lib/supabase/client.ts`
- Create: `apps/web/lib/supabase/server.ts`
- Create: `apps/web/middleware.ts`
- Test: `apps/web/lib/supabase/client.test.ts`

**Interfaces:**
- Consumes: nada nuevo (usa las variables de entorno de Task 1).
- Produces: `crearClienteNavegador(): SupabaseClient`, `crearClienteServidor(): Promise<SupabaseClient>` — usados por toda ruta y página que necesite hablar con Supabase de aquí en adelante.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/lib/supabase/client.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { crearClienteNavegador } from './client';

describe('crearClienteNavegador', () => {
  it('crea un cliente de Supabase usando las variables NEXT_PUBLIC_*', () => {
    const cliente = crearClienteNavegador();
    expect(cliente).toBeDefined();
    expect(typeof cliente.auth.signInWithPassword).toBe('function');
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/web run test`
Expected: FAIL — `Cannot find module './client'`

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/lib/supabase/client.ts`:

```typescript
import { createBrowserClient } from '@supabase/ssr';

export function crearClienteNavegador() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
```

Crear `apps/web/lib/supabase/server.ts`:

```typescript
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

/**
 * Cliente de Supabase para Route Handlers y Server Components: lee la
 * sesión de las cookies de la petición. RLS decide qué puede ver/escribir
 * este usuario — nunca se conmuta a service_role para responder una
 * petición de usuario.
 */
export async function crearClienteServidor() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Llamado desde un Server Component sin permiso de escritura
            // de cookies — el middleware ya se encarga de refrescar la
            // sesión en cada petición, así que esto es seguro de ignorar.
          }
        },
      },
    }
  );
}
```

Crear `apps/web/middleware.ts`:

```typescript
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refresca la sesión si el access token expiró — necesario para que las
  // cookies lleguen vigentes a los Route Handlers.
  await supabase.auth.getUser();

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 1 prueba pasando

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso (confirma que `middleware.ts` y los clientes tipan bien contra Next.js real)

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib apps/web/middleware.ts
git commit -m "feat(web): clientes de Supabase (navegador, servidor) y middleware de sesión"
```

---

## Task 3: Arnés de pruebas de integración contra el proyecto Supabase real

**Files:**
- Create: `apps/web/test/helpers.ts`
- Test: `apps/web/test/helpers.test.ts`
- Modify: `apps/web/package.json` (script `test` ya apunta a vitest; agregar `vitest.config.ts`)
- Create: `apps/web/vitest.config.ts`

**Interfaces:**
- Consumes: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` de `apps/web/.env.local` (Task 1).
- Produces: `clienteDeServicio(): SupabaseClient`, `crearUsuarioDePrueba(): Promise<{id, email, password}>`, `borrarUsuarioDePrueba(userId): Promise<void>`, `clienteComoUsuario(email, password): Promise<SupabaseClient>` — usados por las pruebas de integración de las Tasks 4 y 5.

**Esto prueba contra el proyecto Supabase real (`crono`, ref `ibpmvipsnvjttjbxfklm`), no una simulación** — cada prueba que lo use crea un usuario real vía la API de administración (`service_role`), opera como ese usuario con la `anon key` (igual que lo haría un usuario real de la app), y lo borra al final. Requiere que `apps/web/.env.local` exista con las credenciales reales (Task 1, Step 3).

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/vitest.config.ts`:

```typescript
import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';

export default defineConfig(({ mode }) => ({
  test: {
    include: ['**/*.test.ts'],
    testTimeout: 20000,
    env: loadEnv(mode, process.cwd(), ''),
  },
}));
```

(`loadEnv` hace que Vitest lea `apps/web/.env.local` igual que lo haría Next.js, sin necesitar el prefijo `NEXT_PUBLIC_` para las variables planas que usa el arnés.)

Crear `apps/web/test/helpers.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';

describe('arnés de pruebas de integración', () => {
  it('crea un usuario real, inicia sesión como él y lo borra al final', async () => {
    const usuario = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(usuario.email, usuario.password);
      const { data, error } = await cliente.auth.getUser();
      expect(error).toBeNull();
      expect(data.user?.id).toBe(usuario.id);
    } finally {
      await borrarUsuarioDePrueba(usuario.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/web run test`
Expected: FAIL — `Cannot find module './helpers'`

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/test/helpers.ts`:

```typescript
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;

/**
 * Cliente con privilegios de servicio — se salta RLS a propósito. Solo
 * para crear/borrar los datos de prueba, nunca para ejercitar el
 * comportamiento que se está probando.
 */
export function clienteDeServicio(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface UsuarioDePrueba {
  id: string;
  email: string;
  password: string;
}

export async function crearUsuarioDePrueba(): Promise<UsuarioDePrueba> {
  const email = `prueba-${randomUUID()}@crono-test.local`;
  const password = `Prueba-${randomUUID()}`;
  const admin = clienteDeServicio();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) {
    throw new Error(`No se pudo crear el usuario de prueba: ${error?.message}`);
  }
  return { id: data.user.id, email, password };
}

export async function borrarUsuarioDePrueba(userId: string): Promise<void> {
  const admin = clienteDeServicio();
  await admin.auth.admin.deleteUser(userId);
}

/** Cliente autenticado como ese usuario, con la anon key — el mismo camino que usa la app real. */
export async function clienteComoUsuario(email: string, password: string): Promise<SupabaseClient> {
  const cliente = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`No se pudo iniciar sesión como el usuario de prueba: ${error.message}`);
  }
  return cliente;
}
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 1 prueba pasando (crea, autentica y borra un usuario real en el proyecto `crono`)

- [ ] **Step 5: Commit**

```bash
git add apps/web/vitest.config.ts apps/web/test
git commit -m "test(web): arnés de pruebas de integración contra el proyecto Supabase real"
```

---

## Task 4: Ruta `POST /api/organizations` — crear organización y convertirse en su primer owner

**Files:**
- Create: `apps/web/app/api/organizations/route.ts`
- Test: `apps/web/test/organizations.test.ts`

**Interfaces:**
- Consumes: `crearClienteServidor` (Task 2, aunque la prueba de integración usa el arnés de Task 3 directamente contra Supabase, no invoca el Route Handler en proceso — ver nota de alcance abajo); `clienteComoUsuario`, `crearUsuarioDePrueba`, `borrarUsuarioDePrueba` (Task 3).
- Produces: `POST /api/organizations` — recibe `{ nombre: string }`, devuelve `{ id, nombre }` con 201, o un error 400/401.

**Nota de alcance:** esta prueba ejercita el mismo camino que la ruta usa por dentro (cliente autenticado del usuario → `insert` en `organizations` → `insert` en `memberships` como owner), directamente con `@supabase/supabase-js` contra el proyecto real — no arranca un servidor Next.js. Verificar la ruta HTTP en sí (con cookies reales de navegador) se hace a mano en la Task 6, con la skill `run`. Esto es una decisión deliberada: la ruta es una orquestación delgada de esta misma secuencia, así que probar la secuencia contra RLS real da la confianza que importa; automatizar además el ciclo de vida de un servidor Next.js dentro de Vitest sería una inversión de infraestructura desproporcionada para código de wiring.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/organizations.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';

describe('crear organización y convertirse en su owner', () => {
  it('un usuario recién registrado crea su organización y su membresía de owner', async () => {
    const usuario = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(usuario.email, usuario.password);
      const orgId = randomUUID();

      const { error: orgError } = await cliente
        .from('organizations')
        .insert({ id: orgId, nombre: 'Empresa de prueba' });
      expect(orgError).toBeNull();

      const { error: membershipError } = await cliente
        .from('memberships')
        .insert({ user_id: usuario.id, org_id: orgId, rol: 'owner' });
      expect(membershipError).toBeNull();

      const { data: membresia, error: selectError } = await cliente
        .from('memberships')
        .select('rol')
        .eq('org_id', orgId)
        .single();
      expect(selectError).toBeNull();
      expect(membresia?.rol).toBe('owner');
    } finally {
      await borrarUsuarioDePrueba(usuario.id);
    }
  });

  it('un usuario no puede crear una membresía de owner en una organización ajena ya establecida', async () => {
    const fundador = await crearUsuarioDePrueba();
    const intruso = await crearUsuarioDePrueba();
    try {
      const clienteFundador = await clienteComoUsuario(fundador.email, fundador.password);
      const orgId = randomUUID();
      await clienteFundador.from('organizations').insert({ id: orgId, nombre: 'Empresa ajena' });
      await clienteFundador
        .from('memberships')
        .insert({ user_id: fundador.id, org_id: orgId, rol: 'owner' });

      const clienteIntruso = await clienteComoUsuario(intruso.email, intruso.password);
      const { error } = await clienteIntruso
        .from('memberships')
        .insert({ user_id: intruso.id, org_id: orgId, rol: 'owner' });
      expect(error).not.toBeNull();
    } finally {
      await borrarUsuarioDePrueba(fundador.id);
      await borrarUsuarioDePrueba(intruso.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Estas pruebas ya usan solo `helpers.ts` (Task 3), así que en rigor pasarían incluso sin `route.ts` — lo que estamos verificando en rojo es que **la ruta todavía no existe** para que la app pueda ofrecer este flujo. Confirmar eso:

Run: `ls apps/web/app/api/organizations/route.ts`
Expected: `No such file or directory`

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/app/api/organizations/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { crearClienteServidor } from '@/lib/supabase/server';

export async function POST(request: Request) {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim() : '';
  if (!nombre) {
    return NextResponse.json(
      { error: 'El nombre de la organización es obligatorio' },
      { status: 400 }
    );
  }

  // El id se genera aquí, en el servidor — nunca se depende de `returning
  // id` sobre `organizations`, porque en el instante del INSERT todavía
  // no existe la membresía que la haría visible bajo RLS (ver spec del
  // plan de esquema, migración 0013).
  const orgId = randomUUID();

  const { error: orgError } = await supabase
    .from('organizations')
    .insert({ id: orgId, nombre });
  if (orgError) {
    return NextResponse.json({ error: orgError.message }, { status: 400 });
  }

  const { error: membershipError } = await supabase
    .from('memberships')
    .insert({ user_id: user.id, org_id: orgId, rol: 'owner' });
  if (membershipError) {
    return NextResponse.json({ error: membershipError.message }, { status: 400 });
  }

  return NextResponse.json({ id: orgId, nombre }, { status: 201 });
}
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 3 pruebas pasando (1 de Task 3 + 2 nuevas)

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso (la nueva ruta tipa bien)

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/api/organizations apps/web/test/organizations.test.ts
git commit -m "feat(web): POST /api/organizations — crear organización y primer owner"
```

---

## Task 5: Ruta `GET /api/me` — sesión actual y sus organizaciones

**Files:**
- Create: `apps/web/app/api/me/route.ts`
- Test: `apps/web/test/me.test.ts`

**Interfaces:**
- Consumes: `crearClienteServidor` (Task 2); `crearUsuarioDePrueba`, `borrarUsuarioDePrueba`, `clienteComoUsuario` (Task 3).
- Produces: `GET /api/me` — devuelve `{ userId, email, memberships: [{ org_id, rol, organizations: { nombre } }] }` para el usuario autenticado, o 401 si no hay sesión. Lo consumirá el shell del dashboard (Task 6).

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/me.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';

describe('consultar las organizaciones del usuario autenticado', () => {
  it('devuelve la membresía recién creada, con el nombre de la organización', async () => {
    const usuario = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(usuario.email, usuario.password);
      const orgId = randomUUID();
      await cliente.from('organizations').insert({ id: orgId, nombre: 'Mi empresa' });
      await cliente.from('memberships').insert({ user_id: usuario.id, org_id: orgId, rol: 'owner' });

      const { data, error } = await cliente
        .from('memberships')
        .select('org_id, rol, organizations(nombre)')
        .eq('user_id', usuario.id);

      expect(error).toBeNull();
      expect(data).toHaveLength(1);
      expect(data?.[0]).toMatchObject({ org_id: orgId, rol: 'owner' });
      expect((data?.[0] as any).organizations?.nombre).toBe('Mi empresa');
    } finally {
      await borrarUsuarioDePrueba(usuario.id);
    }
  });

  it('un usuario sin organizaciones recibe una lista vacía, no un error', async () => {
    const usuario = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(usuario.email, usuario.password);
      const { data, error } = await cliente
        .from('memberships')
        .select('org_id, rol, organizations(nombre)')
        .eq('user_id', usuario.id);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    } finally {
      await borrarUsuarioDePrueba(usuario.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `ls apps/web/app/api/me/route.ts`
Expected: `No such file or directory` (mismo criterio que en la Task 4 — las pruebas ejercitan la consulta vía el arnés; lo que falta es la ruta que la app usará)

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/app/api/me/route.ts`:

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

  const { data: memberships, error } = await supabase
    .from('memberships')
    .select('org_id, rol, organizations(nombre)')
    .eq('user_id', user.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ userId: user.id, email: user.email, memberships });
}
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 5 pruebas pasando

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/api/me apps/web/test/me.test.ts
git commit -m "feat(web): GET /api/me — sesión actual y sus organizaciones"
```

---

## Task 6: Páginas mínimas (login, crear organización) y verificación manual end-to-end

**Files:**
- Create: `apps/web/app/login/page.tsx`
- Create: `apps/web/app/dashboard/page.tsx`
- Modify: `apps/web/app/page.tsx` (redirige a `/login` o `/dashboard` según haya sesión)
- Create: `apps/web/README.md`

**Interfaces:**
- Consumes: `crearClienteNavegador` (Task 2), `POST /api/organizations` (Task 4), `GET /api/me` (Task 5).
- Produces: el primer recorrido visual completo — iniciar sesión, crear una organización, verla en el dashboard. No tiene prueba automatizada (es la capa de presentación); se verifica a mano con la skill `run`, como se decidió en la Task 4.

- [ ] **Step 1: Escribir las páginas**

Crear `apps/web/app/login/page.tsx`:

```tsx
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { crearClienteNavegador } from '@/lib/supabase/client';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function iniciarSesion(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    const cliente = crearClienteNavegador();
    const { error: authError } = await cliente.auth.signInWithPassword({ email, password });
    if (authError) {
      setError(authError.message);
      return;
    }
    router.push('/dashboard');
    router.refresh();
  }

  return (
    <main>
      <h1>Iniciar sesión</h1>
      <form onSubmit={iniciarSesion}>
        <label>
          Correo
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <button type="submit">Entrar</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
```

Crear `apps/web/app/dashboard/page.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';

interface Membresia {
  org_id: string;
  rol: string;
  organizations: { nombre: string } | null;
}

export default function DashboardPage() {
  const [membresias, setMembresias] = useState<Membresia[] | null>(null);
  const [nombreNuevaOrg, setNombreNuevaOrg] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function cargarMe() {
    const respuesta = await fetch('/api/me');
    if (!respuesta.ok) {
      setError('No autenticado');
      return;
    }
    const datos = await respuesta.json();
    setMembresias(datos.memberships);
  }

  useEffect(() => {
    cargarMe();
  }, []);

  async function crearOrganizacion(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    const respuesta = await fetch('/api/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: nombreNuevaOrg }),
    });
    if (!respuesta.ok) {
      const datos = await respuesta.json();
      setError(datos.error ?? 'Error al crear la organización');
      return;
    }
    setNombreNuevaOrg('');
    await cargarMe();
  }

  return (
    <main>
      <h1>Mis organizaciones</h1>
      {error && <p role="alert">{error}</p>}
      <ul>
        {membresias?.map((m) => (
          <li key={m.org_id}>
            {m.organizations?.nombre} — {m.rol}
          </li>
        ))}
      </ul>
      <form onSubmit={crearOrganizacion}>
        <label>
          Nombre de la nueva organización
          <input
            value={nombreNuevaOrg}
            onChange={(e) => setNombreNuevaOrg(e.target.value)}
            required
          />
        </label>
        <button type="submit">Crear organización</button>
      </form>
    </main>
  );
}
```

Modificar `apps/web/app/page.tsx`:

```tsx
import { redirect } from 'next/navigation';
import { crearClienteServidor } from '@/lib/supabase/server';

export default async function Home() {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  redirect(user ? '/dashboard' : '/login');
}
```

Crear `apps/web/README.md`:

```markdown
# apps/web

App Next.js de Crono. Consume `packages/domain` (motor de liquidación) y el
proyecto Supabase `crono` (ref `ibpmvipsnvjttjbxfklm`) — esquema y RLS ya
aplicados desde `supabase/migrations`.

## Desarrollo local

Necesita `apps/web/.env.local` con las credenciales del proyecto real (ver
`docs/superpowers/plans/2026-08-21-apps-web-auth-organizaciones.md`, Task 1
Step 3 — no se versiona).

```bash
pnpm --filter @crono/web run dev
```

## Pruebas

```bash
pnpm --filter @crono/web run test
```

Son pruebas de integración contra el proyecto Supabase real (crean y
borran usuarios de prueba con `service_role` — ver `test/helpers.ts`), no
simulaciones. Las rutas de API en sí (con cookies reales de navegador) se
verifican a mano arrancando el servidor de desarrollo — ver la sección
siguiente.

## Verificación manual del recorrido completo

1. `pnpm --filter @crono/web run dev`
2. Abrir `http://localhost:3000` — debe redirigir a `/login`.
3. Sin cuenta todavía: crear un usuario de prueba desde el dashboard de
   Supabase (Authentication → Users → Add user) o con
   `supabase.auth.signUp` desde la consola del navegador.
4. Iniciar sesión con ese usuario.
5. Debe redirigir a `/dashboard`, con la lista de organizaciones vacía.
6. Crear una organización desde el formulario — debe aparecer en la lista
   sin recargar la página completa.
```

- [ ] **Step 2: Correr las pruebas automatizadas existentes (no deben romperse)**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 5 pruebas pasando (sin cambios, esta tarea no toca `test/`)

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 3: Verificación manual con la skill `run`**

Invocar la skill `run` para arrancar `apps/web` y recorrer a mano los 6 pasos de la sección "Verificación manual del recorrido completo" del README recién creado. Confirmar cada paso explícitamente antes de continuar — esta es la única prueba real de que las cookies de sesión, el middleware y las dos rutas funcionan juntas de punta a punta, algo que ninguna de las pruebas automatizadas de este plan verifica por diseño (ver la nota de alcance de la Task 4).

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/login apps/web/app/dashboard apps/web/app/page.tsx apps/web/README.md
git commit -m "feat(web): páginas de login y dashboard — primer recorrido visual completo"
```

---

## Al terminar

Con esto, `apps/web` tiene el primer tramo del esqueleto caminante funcionando de punta a punta: un usuario se registra, inicia sesión, crea su organización y se convierte en su owner — todo contra el proyecto Supabase real, con RLS aplicándose de verdad. Fuera de este plan quedan, para uno siguiente: invitar empleados (requiere la Admin API de Supabase para enviar el correo de invitación, un caso legítimo de `service_role` como job de servidor), las rutas de fichaje (`time_entries`), y el cierre de periodo con el motor de `packages/domain`.
