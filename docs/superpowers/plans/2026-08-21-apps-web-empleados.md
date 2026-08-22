# apps/web — Invitar y gestionar empleados — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir el flujo por el que un owner/admin invita a un empleado por correo real (usando el SMTP de ZeptoMail ya configurado en el proyecto Supabase) y ve la lista de empleados de su organización — el segundo tramo del esqueleto caminante, después de "crear organización".

**Architecture:** Dos rutas delgadas más (`POST /api/employees/invite`, `GET /api/employees`) siguiendo exactamente el mismo patrón que `POST /api/organizations`/`GET /api/me` del plan anterior: sesión + RLS deciden qué puede hacer el usuario. La única novedad es una excepción sancionada y acotada al principio "nunca service_role en una ruta de usuario": crear la cuenta de auth de otra persona (el paso de invitar) requiere privilegios de servicio porque ningún usuario normal puede crear cuentas ajenas — se aísla en un único cliente (`lib/supabase/admin.ts`), usado solo para esa llamada puntual, nunca para leer/escribir datos de negocio.

**Tech Stack:** El mismo stack de `apps/web` (Next.js 16, `@supabase/ssr`, `@supabase/supabase-js`, Vitest) — no se agregan dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-08-20-crono-android-app-design.md` — §5 "RLS real esta vez" (la misma disciplina de sesión+RLS que ya rige `apps/web`).

## Global Constraints

- TypeScript estricto.
- Las rutas de API nunca instancian un cliente `service_role` para responder una petición de usuario — sesión + RLS, siempre — **excepto** la única llamada de `POST /api/employees/invite` que crea la cuenta de auth del invitado (`admin.auth.admin.inviteUserByEmail`), aislada en `lib/supabase/admin.ts` y usada solo ahí.
- Igual que en la creación de organizaciones: cualquier `id` que necesite existir antes de una segunda escritura relacionada se genera en el cliente (`randomUUID()`), nunca se depende de `RETURNING` sobre una fila que RLS podría no dejar leer de vuelta.
- Los errores reales de Postgres/Supabase se registran con `console.error` en el servidor y nunca se devuelven crudos al cliente — se responde un mensaje genérico, mismo código HTTP (lección ya aplicada en el plan anterior, aplicarla aquí desde el principio, no como arreglo posterior).
- Las pruebas automatizadas de este plan **no llaman a `inviteUserByEmail` real** — usan `crearUsuarioDePrueba()` (que usa `admin.auth.admin.createUser`, sin enviar correo) para simular "el usuario invitado ya tiene cuenta de auth" y así probar la lógica de vinculación (empleado + membresía) sin gastar cupo de envío real en cada corrida de pruebas. El envío real de correo (`inviteUserByEmail`, ya usado en producción y ya probado a mano contra ZeptoMail en esta sesión) se verifica una sola vez, a mano, en la Task 5.

---

## Task 1: Cliente de Supabase con privilegios de servicio (excepción sancionada)

**Files:**
- Create: `apps/web/lib/supabase/admin.ts`
- Test: `apps/web/lib/supabase/admin.test.ts`

**Interfaces:**
- Consumes: nada nuevo.
- Produces: `crearClienteAdmin(): SupabaseClient` — usado únicamente por `POST /api/employees/invite` (Task 2), para la llamada a `inviteUserByEmail`.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/lib/supabase/admin.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { crearClienteAdmin } from './admin';

describe('crearClienteAdmin', () => {
  it('crea un cliente de Supabase con privilegios de servicio', () => {
    const cliente = crearClienteAdmin();
    expect(cliente).toBeDefined();
    expect(typeof cliente.auth.admin.inviteUserByEmail).toBe('function');
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/web run test`
Expected: FAIL — `Cannot find module './admin'`

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/lib/supabase/admin.ts`:

```typescript
import { createClient } from '@supabase/supabase-js';

/**
 * Cliente de Supabase con privilegios de servicio. Excepción sancionada
 * al principio "nunca service_role en una ruta que responde una petición
 * de usuario": se usa exclusivamente para crear la cuenta de auth de un
 * empleado invitado (admin.auth.admin.inviteUserByEmail), algo que
 * ningún usuario normal puede hacer por sí mismo. Nunca se usa para
 * leer o escribir datos de negocio en lugar del usuario — eso sigue
 * pasando siempre por crearClienteServidor() (sesión + RLS).
 */
export function crearClienteAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @crono/web run test`
Expected: PASS

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/supabase/admin.ts apps/web/lib/supabase/admin.test.ts
git commit -m "feat(web): cliente de Supabase con privilegios de servicio, para invitar empleados"
```

---

## Task 2: Ruta `POST /api/employees/invite` — crear empleado e invitarlo por correo

**Files:**
- Create: `apps/web/app/api/employees/invite/route.ts`
- Test: `apps/web/test/employees-invite.test.ts`

**Interfaces:**
- Consumes: `crearClienteServidor` (`apps/web/lib/supabase/server.ts`); `crearClienteAdmin` (Task 1); `crearUsuarioDePrueba`, `borrarUsuarioDePrueba`, `clienteComoUsuario` (`apps/web/test/helpers.ts`).
- Produces: `POST /api/employees/invite` — recibe `{ email: string, nombre: string, orgId: string }`, devuelve `{ id, email, nombre }` con 201, o 401/400.

**Nota de alcance (mismo criterio que `POST /api/organizations` del plan anterior):** la prueba de este task ejercita la misma secuencia de escrituras que la ruta hace por dentro (`employees` → `memberships`), usando `crearUsuarioDePrueba()` para simular que el invitado ya tiene cuenta de auth — no llama a `inviteUserByEmail` real, para no gastar cupo de envío en cada corrida. El envío real se verifica a mano en la Task 5.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/employees-invite.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';
import type { UsuarioDePrueba } from './helpers';

describe('invitar empleado y vincular su membresía', () => {
  it('un owner puede dar de alta un empleado y vincular la cuenta de un usuario existente como su membresía', async () => {
    let owner: UsuarioDePrueba | undefined;
    let invitado: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      invitado = await crearUsuarioDePrueba();

      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa con empleados' });
      await clienteOwner
        .from('memberships')
        .insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });

      const employeeId = randomUUID();
      const { error: employeeError } = await clienteOwner
        .from('employees')
        .insert({ id: employeeId, org_id: orgId, nombre: 'Empleada de prueba', email: invitado.email });
      expect(employeeError).toBeNull();

      const { error: membershipError } = await clienteOwner.from('memberships').insert({
        user_id: invitado.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: employeeId,
      });
      expect(membershipError).toBeNull();

      const { data: fila, error: selectError } = await clienteOwner
        .from('memberships')
        .select('rol, employee_id')
        .eq('user_id', invitado.id)
        .eq('org_id', orgId)
        .single();
      expect(selectError).toBeNull();
      expect(fila).toMatchObject({ rol: 'empleado', employee_id: employeeId });
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (invitado) await borrarUsuarioDePrueba(invitado.id);
    }
  });

  it('un empleado (no owner ni admin) no puede dar de alta a otro empleado', async () => {
    let owner: UsuarioDePrueba | undefined;
    let empleado: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      empleado = await crearUsuarioDePrueba();

      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });

      const empleadoId = randomUUID();
      await clienteOwner
        .from('employees')
        .insert({ id: empleadoId, org_id: orgId, nombre: 'Empleado existente' });
      await clienteOwner.from('memberships').insert({
        user_id: empleado.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: empleadoId,
      });

      const clienteEmpleado = await clienteComoUsuario(empleado.email, empleado.password);
      const { error } = await clienteEmpleado
        .from('employees')
        .insert({ id: randomUUID(), org_id: orgId, nombre: 'Otro empleado' });
      expect(error).not.toBeNull();
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (empleado) await borrarUsuarioDePrueba(empleado.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `ls apps/web/app/api/employees/invite/route.ts`
Expected: `No such file or directory` (mismo criterio de alcance que en el plan anterior — la prueba ejercita las mismas operaciones vía el arnés; lo que falta es la ruta que la app va a usar)

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/app/api/employees/invite/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { crearClienteServidor } from '@/lib/supabase/server';
import { crearClienteAdmin } from '@/lib/supabase/admin';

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
  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim() : '';
  const orgId = typeof body?.orgId === 'string' ? body.orgId : '';
  if (!email || !nombre || !orgId) {
    return NextResponse.json(
      { error: 'email, nombre y orgId son obligatorios' },
      { status: 400 }
    );
  }

  // El id se genera aquí, en el servidor — mismo motivo que en la
  // creación de organizaciones: nunca depender de RETURNING sobre una
  // fila recién insertada bajo RLS.
  const employeeId = randomUUID();
  const { error: employeeError } = await supabase
    .from('employees')
    .insert({ id: employeeId, org_id: orgId, nombre, email });
  if (employeeError) {
    console.error('Error creando empleado:', employeeError.message);
    return NextResponse.json({ error: 'No se pudo crear el empleado' }, { status: 400 });
  }

  // Única llamada de toda la ruta que usa el cliente de servicio: crear
  // la cuenta de auth de otra persona no lo puede hacer un usuario
  // normal. Todo lo demás en esta función sigue usando la sesión del
  // owner/admin que hace la petición.
  const admin = crearClienteAdmin();
  const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email);
  if (inviteError || !inviteData.user) {
    console.error('Error invitando usuario:', inviteError?.message);
    // El registro de employees ya quedó creado y no se revierte
    // automáticamente — employees no tiene política de DELETE a
    // propósito (ver plan del esquema, "borrado en duro no"). Misma
    // limitación conocida que la creación de organizaciones: una
    // operación transaccional real queda para un futuro RPC.
    return NextResponse.json({ error: 'No se pudo enviar la invitación' }, { status: 400 });
  }

  const { error: membershipError } = await supabase.from('memberships').insert({
    user_id: inviteData.user.id,
    org_id: orgId,
    rol: 'empleado',
    employee_id: employeeId,
  });
  if (membershipError) {
    console.error('Error creando membresía:', membershipError.message);
    return NextResponse.json(
      { error: 'No se pudo vincular la invitación a la organización' },
      { status: 400 }
    );
  }

  return NextResponse.json({ id: employeeId, email, nombre }, { status: 201 });
}
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 2 pruebas nuevas pasando, ninguna existente rota

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/api/employees/invite apps/web/test/employees-invite.test.ts
git commit -m "feat(web): POST /api/employees/invite — dar de alta e invitar empleados"
```

---

## Task 3: Ruta `GET /api/employees` — listar empleados de la organización

**Files:**
- Create: `apps/web/app/api/employees/route.ts`
- Test: `apps/web/test/employees-list.test.ts`

**Interfaces:**
- Consumes: `crearClienteServidor` (`apps/web/lib/supabase/server.ts`); helpers de `apps/web/test/helpers.ts`.
- Produces: `GET /api/employees?orgId=<uuid>` — devuelve `{ employees: [{ id, nombre, email, activo }] }` para el usuario autenticado, o 401 si no hay sesión, o 400 si falta `orgId`. Lo consumirá la página de empleados (Task 4).

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/employees-list.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';

describe('listar empleados de una organización', () => {
  it('el owner ve los empleados que dio de alta en su organización', async () => {
    const owner = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await cliente.from('organizations').insert({ id: orgId, nombre: 'Empresa con empleados' });
      await cliente.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      await cliente
        .from('employees')
        .insert({ id: randomUUID(), org_id: orgId, nombre: 'Empleada uno', email: 'uno@example.com' });
      await cliente
        .from('employees')
        .insert({ id: randomUUID(), org_id: orgId, nombre: 'Empleada dos', email: 'dos@example.com' });

      const { data, error } = await cliente
        .from('employees')
        .select('nombre, email, activo')
        .eq('org_id', orgId)
        .order('nombre');
      expect(error).toBeNull();
      expect(data).toHaveLength(2);
      expect(data?.[0]).toMatchObject({ nombre: 'Empleada uno', activo: true });
    } finally {
      await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('el owner de otra organización no ve estos empleados', async () => {
    const ownerA = await crearUsuarioDePrueba();
    const ownerB = await crearUsuarioDePrueba();
    try {
      const clienteA = await clienteComoUsuario(ownerA.email, ownerA.password);
      const orgId = randomUUID();
      await clienteA.from('organizations').insert({ id: orgId, nombre: 'Org A' });
      await clienteA.from('memberships').insert({ user_id: ownerA.id, org_id: orgId, rol: 'owner' });
      await clienteA
        .from('employees')
        .insert({ id: randomUUID(), org_id: orgId, nombre: 'Empleada de A', email: 'a@example.com' });

      const clienteB = await clienteComoUsuario(ownerB.email, ownerB.password);
      const { data, error } = await clienteB.from('employees').select('nombre').eq('org_id', orgId);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    } finally {
      await borrarUsuarioDePrueba(ownerA.id);
      await borrarUsuarioDePrueba(ownerB.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `ls apps/web/app/api/employees/route.ts`
Expected: `No such file or directory`

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/app/api/employees/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get('orgId');
  if (!orgId) {
    return NextResponse.json({ error: 'Falta el parámetro orgId' }, { status: 400 });
  }

  const { data: employees, error } = await supabase
    .from('employees')
    .select('id, nombre, email, activo')
    .eq('org_id', orgId)
    .order('nombre');
  if (error) {
    console.error('Error listando empleados:', error.message);
    return NextResponse.json({ error: 'No se pudo consultar los empleados' }, { status: 400 });
  }

  return NextResponse.json({ employees });
}
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 2 pruebas nuevas pasando, ninguna existente rota

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/api/employees/route.ts apps/web/test/employees-list.test.ts
git commit -m "feat(web): GET /api/employees — listar empleados de una organización"
```

---

## Task 4: Página de empleados — lista e invitación desde el dashboard

**Files:**
- Create: `apps/web/app/dashboard/empleados/page.tsx`
- Modify: `apps/web/app/dashboard/page.tsx:52-56` (agregar un enlace a la organización que lleve a su página de empleados)

**Interfaces:**
- Consumes: `GET /api/employees?orgId=` (Task 3), `POST /api/employees/invite` (Task 2).
- Produces: la página `/dashboard/empleados/[orgId]` — no tiene prueba automatizada (capa de presentación, mismo criterio que las páginas del plan anterior); se verifica a mano en la Task 5.

- [ ] **Step 1: Escribir la página**

Crear `apps/web/app/dashboard/empleados/[orgId]/page.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

interface Empleado {
  id: string;
  nombre: string;
  email: string | null;
  activo: boolean;
}

export default function EmpleadosPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;
  const [empleados, setEmpleados] = useState<Empleado[] | null>(null);
  const [email, setEmail] = useState('');
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function cargarEmpleados() {
    const respuesta = await fetch(`/api/employees?orgId=${orgId}`);
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      setError(datos?.error ?? 'No se pudo cargar la lista de empleados');
      return;
    }
    setEmpleados(datos?.employees ?? []);
  }

  useEffect(() => {
    cargarEmpleados();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  async function invitarEmpleado(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      const respuesta = await fetch('/api/employees/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, nombre, orgId }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'Error al invitar al empleado');
        return;
      }
      setEmail('');
      setNombre('');
      await cargarEmpleados();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main>
      <h1>Empleados</h1>
      {error && <p role="alert">{error}</p>}
      <ul>
        {empleados?.map((e) => (
          <li key={e.id}>
            {e.nombre} — {e.email} {e.activo ? '' : '(inactivo)'}
          </li>
        ))}
      </ul>
      <form onSubmit={invitarEmpleado}>
        <label>
          Nombre
          <input value={nombre} onChange={(ev) => setNombre(ev.target.value)} required />
        </label>
        <label>
          Correo
          <input
            type="email"
            value={email}
            onChange={(ev) => setEmail(ev.target.value)}
            required
          />
        </label>
        <button type="submit" disabled={enviando}>
          {enviando ? 'Invitando…' : 'Invitar empleado'}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 2: Enlazar la organización a su página de empleados**

En `apps/web/app/dashboard/page.tsx`, el `<li>` que lista cada membresía actualmente muestra:

```tsx
<li key={m.org_id}>
  {m.organizations?.nombre} — {m.rol}
</li>
```

Cambiarlo para incluir un enlace:

```tsx
<li key={m.org_id}>
  {m.organizations?.nombre} — {m.rol}{' '}
  <a href={`/dashboard/empleados/${m.org_id}`}>Ver empleados</a>
</li>
```

Agregar el import de `Link` no es necesario — un `<a>` normal es suficiente para esta etapa (sin navegación del lado del cliente optimizada; se puede cambiar a `next/link` más adelante sin romper nada).

- [ ] **Step 3: Verificar que las pruebas existentes siguen pasando y que compila**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — mismas pruebas de antes, esta tarea no toca `test/`

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso, con la nueva ruta `/dashboard/empleados/[orgId]` listada

- [ ] **Step 4: Commit**

```bash
git add "apps/web/app/dashboard/empleados" apps/web/app/dashboard/page.tsx
git commit -m "feat(web): página de empleados — lista e invitación desde el dashboard"
```

---

## Task 5: Verificación manual end-to-end, incluida la invitación real por correo

**Files:**
- Ninguno nuevo — esta tarea es enteramente de verificación.

**Interfaces:**
- Consumes: todo lo de las Tasks 1-4.
- Produces: confirmación de que el recorrido completo funciona, incluida la única pieza que las pruebas automatizadas deliberadamente no cubren: el envío real de la invitación por correo vía ZeptoMail.

- [ ] **Step 1: Arrancar la app y recorrer el flujo a mano**

Invocar la skill `run` para arrancar `apps/web` (`pnpm --filter @crono/web run dev`) y, con un usuario de sesión ya autenticado (crear uno de prueba si hace falta, igual que en la verificación manual del plan anterior):

1. Entrar a `/dashboard`, crear una organización si no hay ninguna.
2. Click en "Ver empleados" — debe llevar a `/dashboard/empleados/<orgId>` con la lista vacía.
3. Llenar el formulario con un correo real de prueba — usar una variante con "+" del correo del usuario (ej. `juanfe.gutierrez+prueba@gmail.com`, que Gmail entrega en la misma bandeja sin chocar con invitaciones previas a la dirección exacta) y un nombre cualquiera.
4. Enviar — debe aparecer en la lista sin recargar la página, y el botón debe mostrar "Invitando…" mientras dura la petición.
5. Confirmar que el correo de invitación llegó de verdad (revisar bandeja, incluido spam) — esta es la única prueba real de que `inviteUserByEmail` + el SMTP de ZeptoMail configurado en esta sesión funcionan juntos a través de la ruta real de la app, no solo de un script suelto.
6. Revisar la consola del navegador — cero errores.

- [ ] **Step 2: Reportar el resultado**

Confirmar explícitamente cada uno de los 6 puntos del Step 1 antes de dar la tarea por completa — si el correo no llega, no asumir que es el mismo problema de spam-warmup ya visto antes sin confirmarlo: revisar los logs de Auth de Supabase para descartar un error real en la ruta.

---

## Al terminar

Con esto, un owner puede invitar empleados de verdad por correo y verlos en una lista — el segundo tramo del esqueleto caminante. Fuera de este plan quedan, para uno siguiente: la aceptación de la invitación desde el lado del empleado (poner contraseña, ver su propia jornada), las rutas de fichaje (`time_entries`), y el cierre de periodo con el motor de `packages/domain`.
