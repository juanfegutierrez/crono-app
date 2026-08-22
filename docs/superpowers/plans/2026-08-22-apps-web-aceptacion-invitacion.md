# apps/web — Aceptación de invitación del empleado — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Corrección post-implementación (2026-08-22):** todo lo que este documento dice sobre `GET /auth/confirm` + `verifyOtp({token_hash, type})` describe un mecanismo que **nunca funcionó con un correo de invitación real** — y eso no se limita a las Tasks 1-2: también son parte de ese diseño descartado la línea de **Architecture** de arriba, las Global Constraints que mencionan `/auth/confirm`/`verifyOtp`, y el texto de la Task 4 (incluido su Step 1, ver la corrección puntual más abajo). Se implementó, se revisó, y se ejecutó su verificación manual tal como está escrita, pero la Task 4 (verificación end-to-end con un correo real) reveló que `inviteUserByEmail` no soporta PKCE, así que el enlace real de Supabase entrega la sesión en el **fragmento** de la URL (`#access_token=...`), nunca en `?token_hash=...`. Ver la nota equivalente al inicio de la spec (`docs/superpowers/specs/2026-08-22-apps-web-aceptacion-invitacion-design.md`) para el diagnóstico completo. **Corrección aplicada en commit `356d7ef`:** `redirectTo` apunta directo a `/aceptar-invitacion`, que ahora establece la sesión leyendo el fragmento del lado del cliente (`setSession` manual) y maneja el caso de enlace vencido/inválido (`#error=...`). Se eliminaron por completo `GET /auth/confirm`, `/auth/confirm-error` y `auth-confirm.test.ts` — el texto de las Tasks 1-2 (y el resto de las menciones señaladas arriba) describe código y URLs que ya no existen en el repo; se deja sin reescribir como registro de lo que se intentó y por qué se corrigió, no como la fuente de verdad de cómo funciona el código hoy.

**Goal:** Que un empleado invitado pueda hacer clic en el enlace real de su correo, poner contraseña, y entrar a una vista mínima propia — el tercer tramo del esqueleto caminante, después de "invitar empleado".

**Architecture:** Una ruta nueva (`GET /auth/confirm`) recibe el token del correo de invitación de Supabase, activa la sesión vía `verifyOtp` (sesión+cookies, nunca `service_role`), y redirige a una página cliente (`/aceptar-invitacion`) donde el empleado pone su contraseña con `auth.updateUser`. De ahí pasa a `/bienvenida`, una página mínima para el rol `empleado`. El enrutamiento por rol es un chequeo simple por página vía `/api/me` (ya existe, sin cambios) — no se toca el middleware.

**Tech Stack:** El mismo stack de `apps/web` (Next.js 16, `@supabase/ssr`, `@supabase/supabase-js` 2.112.3, Vitest) — no se agregan dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-08-22-apps-web-aceptacion-invitacion-design.md`

## Global Constraints

- TypeScript estricto.
- `/auth/confirm` usa únicamente `crearClienteServidor()` (sesión + cookies) — nunca un cliente `service_role`. El token del correo de invitación es la única prueba de identidad que necesita este flujo.
- Los errores reales de Supabase (`verifyOtp` fallido) se registran con `console.error` en el servidor y nunca se exponen crudos al cliente — se redirige a una página de error genérica.
- Los errores de validación de auth del lado del cliente (contraseña débil, no coincide la confirmación) SÍ se muestran tal cual al usuario en `/aceptar-invitacion` — mismo criterio que ya usa `login/page.tsx` hoy (`setError(authError.message)`). Es distinto de los errores crudos de Postgres/RLS, que sí se enmascaran.
- El enrutamiento por rol es un chequeo simple por página: cada página consulta `GET /api/me` (ya existe, no cambia) y redirige según `rol` con `router.push` — no se toca `middleware.ts`.
- Regla de empate ya decidida: un usuario `empleado` en una organización y `owner`/`admin` en otra aterriza en `/dashboard`, no en `/bienvenida`.
- Las pruebas automatizadas de `/auth/confirm` usan `admin.auth.admin.generateLink({ type: 'invite', email })` (genera el token sin enviar correo) — nunca `inviteUserByEmail` real, para no gastar cupo de envío en cada corrida. El envío real ya se verifica en la Task 4 (manual).

---

## Task 1: Ruta `GET /auth/confirm` + página de error + `redirectTo` en la invitación

**Files:**
- Create: `apps/web/app/auth/confirm/route.ts`
- Create: `apps/web/app/auth/confirm-error/page.tsx`
- Modify: `apps/web/app/api/employees/invite/route.ts`
- Test: `apps/web/test/auth-confirm.test.ts`

**Interfaces:**
- Consumes: `crearClienteServidor` (`apps/web/lib/supabase/server.ts`); `clienteDeServicio` (`apps/web/test/helpers.ts`).
- Produces: `GET /auth/confirm?token_hash=<string>&type=<string>` — redirige (307) a `/aceptar-invitacion` con sesión activa si el token es válido, o a `/auth/confirm-error` (sin sesión) si falta algún parámetro o el token es inválido/expirado/ya usado. `POST /api/employees/invite` ahora envía a los invitados a `${origin}/auth/confirm` en vez de al Site URL por defecto.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/auth-confirm.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { clienteDeServicio } from './helpers';

// La ruta real usa `cookies()` de `next/headers`, que depende del
// almacenamiento por-petición que arma el runtime de Next para peticiones
// servidas de verdad. Fuera de ese contexto (aquí, bajo vitest) no existe
// tal almacenamiento, así que se sustituye por un jar de cookies en
// memoria — el mismo patrón ya usado en `employees-invite-route.test.ts`.
let cookieJar: { name: string; value: string }[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: (name: string, value: string) => {
      cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
    },
  }),
}));

const { GET } = await import('../app/auth/confirm/route');

function peticionConfirmar(params: Record<string, string>): Request {
  const url = new URL('http://localhost/auth/confirm');
  Object.entries(params).forEach(([clave, valor]) => url.searchParams.set(clave, valor));
  return new Request(url);
}

describe('GET /auth/confirm', () => {
  it('un token de invitación válido activa la sesión y redirige a /aceptar-invitacion', async () => {
    cookieJar = [];
    const admin = clienteDeServicio();
    const email = `invitado-${randomUUID()}@crono-test.local`;
    let userId: string | undefined;
    try {
      // generateLink crea el token sin enviar el correo real — el envío
      // real ya se verifica a mano en la Task 4.
      const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email });
      expect(error).toBeNull();
      userId = data.user?.id;
      expect(data.properties?.hashed_token).toBeDefined();

      const response = await GET(
        peticionConfirmar({ token_hash: data.properties!.hashed_token, type: 'invite' })
      );

      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toContain('/aceptar-invitacion');
      expect(cookieJar.length).toBeGreaterThan(0);
    } finally {
      if (userId) await admin.auth.admin.deleteUser(userId);
    }
  });

  it('un token inválido redirige a /auth/confirm-error sin crear sesión', async () => {
    cookieJar = [];

    const response = await GET(
      peticionConfirmar({ token_hash: 'no-existe-de-verdad', type: 'invite' })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/auth/confirm-error');
    expect(cookieJar.length).toBe(0);
  });

  it('sin token_hash redirige a /auth/confirm-error', async () => {
    cookieJar = [];

    const response = await GET(peticionConfirmar({ type: 'invite' }));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/auth/confirm-error');
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/web run test`
Expected: FAIL — `Cannot find module '../app/auth/confirm/route'`

- [ ] **Step 3: Escribir la implementación de la ruta**

Crear `apps/web/app/auth/confirm/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const { origin, searchParams } = new URL(request.url);
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type');

  if (!tokenHash || !type) {
    return NextResponse.redirect(`${origin}/auth/confirm-error`);
  }

  const supabase = await crearClienteServidor();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    console.error('Error verificando el enlace de invitación:', error);
    return NextResponse.redirect(`${origin}/auth/confirm-error`);
  }

  return NextResponse.redirect(`${origin}/aceptar-invitacion`);
}
```

- [ ] **Step 4: Escribir la página de error**

Crear `apps/web/app/auth/confirm-error/page.tsx`:

```tsx
export default function ConfirmarInvitacionErrorPage() {
  return (
    <main>
      <h1>Enlace no válido</h1>
      <p>
        Este enlace de invitación ya no es válido — puede que haya expirado o
        que ya se haya usado. Pide una nueva invitación a quien te invitó.
      </p>
    </main>
  );
}
```

- [ ] **Step 5: Pasar `redirectTo` al invitar**

En `apps/web/app/api/employees/invite/route.ts`, agregar la extracción de `origin` justo después de crear el cliente de sesión:

```typescript
export async function POST(request: Request) {
  const supabase = await crearClienteServidor();
  const { origin } = new URL(request.url);
  const {
```

Y cambiar la llamada a `inviteUserByEmail` (línea con `admin.auth.admin.inviteUserByEmail(email)`) para pasar `redirectTo`:

```typescript
    const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
      email,
      { redirectTo: `${origin}/auth/confirm` }
    );
```

- [ ] **Step 6: Verificar que pasan**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 3 pruebas nuevas pasando, ninguna existente rota (las pruebas de `employees-invite*.test.ts` no ejercitan `inviteUserByEmail` real, así que no les afecta este cambio)

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso, con `/auth/confirm` y `/auth/confirm-error` listadas

- [ ] **Step 7: Commit**

```bash
git add apps/web/app/auth/confirm apps/web/app/api/employees/invite/route.ts apps/web/test/auth-confirm.test.ts
git commit -m "feat(web): GET /auth/confirm — activar sesión desde el enlace de invitación"
```

---

## Task 2: Página `/aceptar-invitacion` — poner contraseña

**Files:**
- Create: `apps/web/app/aceptar-invitacion/page.tsx`

**Interfaces:**
- Consumes: `crearClienteNavegador` (`apps/web/lib/supabase/client.ts`).
- Produces: la página `/aceptar-invitacion` — no tiene prueba automatizada (capa de presentación, mismo criterio que las demás páginas de planes anteriores); se verifica a mano en la Task 4.

**Nota de alcance:** esta página asume que ya llegó con sesión activa (paso previo de la Task 1). Si no hay sesión — por ejemplo, alguien entra directo a esta URL sin pasar por `/auth/confirm` — redirige a `/login` sin mostrar error.

- [ ] **Step 1: Escribir la página**

Crear `apps/web/app/aceptar-invitacion/page.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { crearClienteNavegador } from '@/lib/supabase/client';

export default function AceptarInvitacionPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    async function verificarSesion() {
      const cliente = crearClienteNavegador();
      const {
        data: { user },
      } = await cliente.auth.getUser();
      if (!user) {
        router.push('/login');
      }
    }
    verificarSesion();
  }, [router]);

  async function ponerContrasena(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);

    if (password !== confirmacion) {
      setError('Las contraseñas no coinciden');
      return;
    }

    setEnviando(true);
    try {
      const cliente = crearClienteNavegador();
      const { error: authError } = await cliente.auth.updateUser({ password });
      if (authError) {
        setError(authError.message);
        return;
      }
      router.push('/bienvenida');
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main>
      <h1>Elige tu contraseña</h1>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={ponerContrasena}>
        <label>
          Contraseña
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <label>
          Confirmar contraseña
          <input
            type="password"
            value={confirmacion}
            onChange={(e) => setConfirmacion(e.target.value)}
            required
          />
        </label>
        <button type="submit" disabled={enviando}>
          {enviando ? 'Guardando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 2: Verificar que las pruebas existentes siguen pasando y que compila**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — mismas pruebas de antes, esta tarea no toca `test/`

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso, con `/aceptar-invitacion` listada

- [ ] **Step 3: Commit**

```bash
git add apps/web/app/aceptar-invitacion
git commit -m "feat(web): página /aceptar-invitacion — el empleado invitado pone su contraseña"
```

---

## Task 3: Página `/bienvenida` + redirección simétrica en `/dashboard`

**Files:**
- Create: `apps/web/app/bienvenida/page.tsx`
- Modify: `apps/web/app/dashboard/page.tsx`

**Interfaces:**
- Consumes: `GET /api/me` (ya existe, sin cambios) — devuelve `{ userId, email, memberships: [{ org_id, rol, organizations: { nombre } }] }`.
- Produces: la página `/bienvenida` — no tiene prueba automatizada; se verifica a mano en la Task 4.

**Nota de alcance:** el enrutamiento por rol vive en estas dos páginas, no en el middleware — decisión explícita de la spec para esta etapa. Regla de empate: si alguna membresía es `owner`/`admin`, gana esa vista aunque también haya una membresía `empleado` en otra organización.

- [ ] **Step 1: Escribir la página de bienvenida**

Crear `apps/web/app/bienvenida/page.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

interface Membresia {
  org_id: string;
  rol: string;
  organizations: { nombre: string } | null;
}

export default function BienvenidaPage() {
  const router = useRouter();
  const [membresias, setMembresias] = useState<Membresia[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function cargarMe() {
      const respuesta = await fetch('/api/me');
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo consultar la sesión');
        return;
      }
      const lista: Membresia[] = datos?.memberships ?? [];
      const esGestor = lista.some((m) => m.rol === 'owner' || m.rol === 'admin');
      if (esGestor) {
        router.push('/dashboard');
        return;
      }
      setMembresias(lista);
    }
    cargarMe();
  }, [router]);

  return (
    <main>
      <h1>¡Listo!</h1>
      {error && <p role="alert">{error}</p>}
      {membresias && (
        <p>
          Ya tienes acceso a{' '}
          {membresias
            .map((m) => m.organizations?.nombre)
            .filter(Boolean)
            .join(', ')}
          . Pronto podrás fichar tu jornada aquí.
        </p>
      )}
    </main>
  );
}
```

- [ ] **Step 2: Agregar la redirección simétrica en `/dashboard`**

En `apps/web/app/dashboard/page.tsx`, agregar el import de `useRouter` junto al de `useState`/`useEffect`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
```

Declarar `router` al inicio del componente:

```tsx
export default function DashboardPage() {
  const router = useRouter();
  const [membresias, setMembresias] = useState<Membresia[] | null>(null);
```

Y cambiar `cargarMe` (hoy hace `setMembresias(datos?.memberships ?? [])` al final) para redirigir si nadie es owner/admin:

```tsx
  async function cargarMe() {
    const respuesta = await fetch('/api/me');
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      // No todo fallo aquí es de autenticación: /api/me también responde 400
      // si la consulta a la base falla. Se reporta lo que diga el servidor.
      setError(datos?.error ?? 'No se pudo consultar la sesión');
      return;
    }
    const lista: Membresia[] = datos?.memberships ?? [];
    const esGestor = lista.some((m) => m.rol === 'owner' || m.rol === 'admin');
    if (!esGestor) {
      router.push('/bienvenida');
      return;
    }
    setMembresias(lista);
  }
```

- [ ] **Step 3: Verificar que las pruebas existentes siguen pasando y que compila**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — mismas pruebas de antes, esta tarea no toca `test/`

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso, con `/bienvenida` listada

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/bienvenida apps/web/app/dashboard/page.tsx
git commit -m "feat(web): página /bienvenida y redirección por rol entre dashboard y bienvenida"
```

---

## Task 4: Verificación manual end-to-end, incluida la invitación real por correo

**Files:**
- Ninguno nuevo — esta tarea es enteramente de verificación.

**Interfaces:**
- Consumes: todo lo de las Tasks 1-3.
- Produces: confirmación de que el recorrido completo funciona, incluida la única pieza que las pruebas automatizadas deliberadamente no cubren: que un correo de invitación real, enviado por la ruta real, contiene un enlace que de verdad lleva a `/auth/confirm` y no al Site URL por defecto.

**Nota importante sobre las dos invitaciones ya pendientes:** los correos ya enviados a `juanfe.gutierrez@gmail.com` y `juanfe.gutierrez+prueba@gmail.com` (del plan de empleados) llevan un `redirect_to` que quedó fijado en el momento en que se generaron — **antes** de que existiera esta ruta. Hacer clic en esos enlaces viejos no probará este flujo nuevo. Además, la lógica de "reutilizar cuenta existente" de `POST /api/employees/invite` (ver plan anterior) hace que invitar de nuevo esas direcciones nunca dispare un correo nuevo — ya tienen cuenta de auth. Por eso esta verificación usa una **tercera dirección real, nueva**: `juanfe.gutierrez+aceptar@gmail.com`.

- [ ] **Step 1: Confirmar la lista de Redirect URLs en el proyecto Supabase real**

Antes de invitar a nadie, confirmar que `http://localhost:3100/auth/confirm` (o un comodín `http://localhost:3100/**`) está en la lista de "Redirect URLs" permitidas del proyecto Supabase real (ref `ibpmvipsnvjttjbxfklm`) — en el dashboard, "Authentication → URL Configuration → Redirect URLs". Si no está, Supabase ignora el `redirectTo` que manda la app y cae al Site URL por defecto, y todo lo que sigue fallaría en silencio. Agregarlo si falta.

> **Corrección:** `/auth/confirm` es la URL equivocada — ver la nota de corrección al inicio de este documento. La URL real que debe estar en el allow-list es `/aceptar-invitacion` (o un comodín que la cubra, como `http://localhost:3100/**`).

- [ ] **Step 2: Arrancar la app y automatizar lo que se pueda sin gastar un correo real de más**

Invocar la skill `run` para arrancar `apps/web` en el puerto 3100. Con un usuario de sesión de prueba (owner de una organización nueva, creado igual que en verificaciones manuales anteriores):

1. Ir a `/dashboard/empleados/<orgId>`, invitar a `juanfe.gutierrez+aceptar@gmail.com` desde el formulario real — esto dispara el `inviteUserByEmail` real, con el `redirectTo` nuevo.
2. Confirmar del lado del servidor (vía `admin.auth.admin.listUsers()`, mismo chequeo que en la verificación del plan anterior) que la cuenta quedó con `invited_at` puesto y sin error.
3. Por separado, usando `admin.auth.admin.generateLink({ type: 'invite', email })` sobre una dirección de prueba distinta (sin enviar correo real), conducir un navegador headless (Playwright) directo a la URL `/auth/confirm?token_hash=<hashed_token>&type=invite`, y recorrer el resto a mano por script: llega a `/aceptar-invitacion`, llena y confirma la contraseña, aterriza en `/bienvenida` con el texto esperado, cero errores de consola.
4. Repetir el punto 3 con una cuenta de prueba de rol mixto (empleado en una organización, owner en otra) para confirmar que aterriza en `/dashboard`, no en `/bienvenida`.
5. Limpiar las cuentas de prueba usadas en los puntos 3 y 4 (no la de `+aceptar@gmail.com`, que sigue en el punto 6).

- [ ] **Step 3: Confirmar el correo real con el usuario**

Pedir al usuario que revise la bandeja de `juanfe.gutierrez+aceptar@gmail.com` (incluido spam), haga clic en el enlace real, ponga una contraseña, y confirme que llega a `/bienvenida` con el mensaje correcto — esta es la única prueba de que ZeptoMail + Supabase + la ruta nueva funcionan juntos de punta a punta con un enlace de verdad, no uno generado por script.

- [ ] **Step 4: Reportar el resultado**

Confirmar explícitamente cada punto antes de dar la tarea por completa: Redirect URLs correctas, invitación real disparada sin error, recorrido automatizado limpio (ambos casos: empleado puro y rol mixto), cero errores de consola, y confirmación del usuario de que el correo real llegó y el recorrido funcionó de punta a punta.

---

## Al terminar

Con esto, un empleado invitado puede aceptar su invitación de verdad, poner contraseña, y entrar a una vista mínima propia — el tercer tramo del esqueleto caminante. Fuera de este plan quedan, para uno siguiente: las rutas de fichaje (`time_entries`, ahora sí con un empleado real que puede iniciar sesión) y el cierre de periodo con el motor de `packages/domain`.
