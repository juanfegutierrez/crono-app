# apps/web — Fichaje y cierre de periodo — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el empleado ficha su jornada real desde la web y el owner vea el resumen liquidado con el motor de `packages/domain` — el cuarto y último tramo del esqueleto caminante original.

**Architecture:** Crear una organización ahora también crea su primera `work_policies` (3 datos: salario mensual, días laborales/semana, si se descuenta el almuerzo — el motor calcula la hora ordinaria y la cuota legal solo). El empleado marca su jornada con 4 botones que llaman a una ruta que resuelve `employee_id` de la sesión y usa la hora del servidor. El owner puede ver/corregir cualquier fichaje (con bitácora) y cerrar un periodo, que junta política + festivos + fichajes por empleado, llama `liquidarPeriodo` excluyendo los días que no se puedan liquidar, y guarda el resultado.

**Tech Stack:** El mismo stack de `apps/web` (Next.js 16, `@supabase/ssr`, `@supabase/supabase-js` 2.112.3, Vitest) más `@crono/domain` (ya es dependencia del workspace, todavía no se usa desde `apps/web`).

**Spec:** `docs/superpowers/specs/2026-08-22-apps-web-fichaje-cierre-periodo-design.md`

## Global Constraints

- TypeScript estricto.
- Ninguna ruta nueva usa `service_role` — todas usan `crearClienteServidor()` (sesión + RLS), igual que el resto de la app.
- `employee_id` nunca viaja en el body de `POST /api/time-entries/marcar` — se resuelve siempre desde `memberships` del usuario autenticado.
- La hora de cada marca del empleado es la del **servidor** (`new Date()` en la ruta), nunca un valor que mande el cliente.
- Offset horario fijo: Colombia, `-300` minutos, no configurable por organización.
- Festivos: se leen de la tabla `holidays` (país `'CO'`), nunca del paquete.
- Tasas legales: se usa el valor por defecto del paquete (`TASAS_COLOMBIA`), no se lee `labor_rates` de la base — decisión explícita de esta etapa.
- El cierre de periodo nunca falla por un empleado o un día malo: los días que no se puedan liquidar se excluyen y se listan, el resto sigue.
- Los errores reales de Postgres/Supabase se registran con `console.error` en el servidor y nunca se exponen crudos al cliente — mismo criterio de siempre.
- Las correcciones del owner a un fichaje (`PUT /api/time-entries`) quedan en `audit_log` (`entidad: 'time_entries'`, `antes`/`despues`, `actor`).

---

## Task 1: `work_policies` al crear la organización

**Files:**
- Modify: `apps/web/app/api/organizations/route.ts`
- Modify: `apps/web/app/dashboard/page.tsx`
- Test: `apps/web/test/organizations-policy.test.ts`

**Interfaces:**
- Consumes: `cuotaMensual` (`@crono/domain`); `crearClienteServidor` (`apps/web/lib/supabase/server.ts`).
- Produces: `POST /api/organizations` ahora acepta `{ nombre, salarioMensual, diasSemana, descuentoAlmuerzo }` y además de `organizations`+`memberships` crea la primera fila de `work_policies` (`vigente_desde` = hoy, `vigente_hasta` = null).

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/organizations-policy.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { createServerClient } from '@supabase/ssr';
import { cuotaMensual } from '@crono/domain';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteDeServicio } from './helpers';
import type { UsuarioDePrueba } from './helpers';

let cookieJar: { name: string; value: string }[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: (name: string, value: string) => {
      cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
    },
  }),
}));

const { POST } = await import('../app/api/organizations/route');

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

async function iniciarSesionEnCookieJar(email: string, password: string): Promise<void> {
  cookieJar = [];
  const cliente = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieJar,
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value }) => {
          cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
        });
      },
    },
  });
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`No se pudo iniciar sesión en el jar de cookies: ${error.message}`);
  }
}

function peticionCrearOrg(body: unknown): Request {
  return new Request('http://localhost/api/organizations', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/organizations (con política laboral)', () => {
  it('crea la organización y su primera work_policy con la hora ordinaria calculada', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);

      const hoy = new Date();
      const cuotaEsperada = cuotaMensual(hoy.getUTCMonth() + 1, hoy.getUTCFullYear());

      const respuesta = await POST(
        peticionCrearOrg({
          nombre: 'Empresa con política',
          salarioMensual: 1300000,
          diasSemana: 6,
          descuentoAlmuerzo: true,
        })
      );
      expect(respuesta.status).toBe(201);
      const { id: orgId } = await respuesta.json();

      const servicio = clienteDeServicio();
      const { data: politica, error } = await servicio
        .from('work_policies')
        .select('dias_semana, descuento_almuerzo, valor_hora_ordinaria')
        .eq('org_id', orgId)
        .single();
      expect(error).toBeNull();
      expect(politica).toMatchObject({
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: Math.round((1300000 / cuotaEsperada) * 100) / 100,
      });
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('rechaza la creación si falta algún dato de la política', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);

      const respuesta = await POST(peticionCrearOrg({ nombre: 'Sin política' }));
      expect(respuesta.status).toBe(400);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/web run test`
Expected: FAIL — `politica` es `null` (la ruta todavía no crea `work_policies`), o el segundo caso no rechaza nada porque `nombre` solo ya basta hoy.

- [ ] **Step 3: Escribir la implementación de la ruta**

Reemplazar el contenido de `apps/web/app/api/organizations/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { cuotaMensual } from '@crono/domain';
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
  const salarioMensual = typeof body?.salarioMensual === 'number' ? body.salarioMensual : NaN;
  const diasSemana = typeof body?.diasSemana === 'number' ? body.diasSemana : NaN;
  const descuentoAlmuerzo =
    typeof body?.descuentoAlmuerzo === 'boolean' ? body.descuentoAlmuerzo : null;
  if (
    !nombre ||
    !Number.isFinite(salarioMensual) ||
    salarioMensual <= 0 ||
    !Number.isInteger(diasSemana) ||
    diasSemana < 1 ||
    diasSemana > 7 ||
    descuentoAlmuerzo === null
  ) {
    return NextResponse.json(
      { error: 'nombre, salarioMensual, diasSemana y descuentoAlmuerzo son obligatorios' },
      { status: 400 }
    );
  }

  // El id se genera aquí, en el servidor — nunca se depende de `returning
  // id` sobre `organizations`, porque en el instante del INSERT todavía
  // no existe la membresía que la haría visible bajo RLS.
  const orgId = randomUUID();

  const { error: orgError } = await supabase
    .from('organizations')
    .insert({ id: orgId, nombre });
  if (orgError) {
    console.error('Error al insertar la organización:', orgError);
    return NextResponse.json({ error: 'No se pudo crear la organización' }, { status: 400 });
  }

  const { error: membershipError } = await supabase
    .from('memberships')
    .insert({ user_id: user.id, org_id: orgId, rol: 'owner' });
  if (membershipError) {
    console.error('Error al insertar la membresía de owner:', membershipError);
    return NextResponse.json({ error: 'No se pudo crear la organización' }, { status: 400 });
  }

  const hoy = new Date();
  // La cuota mensual la calcula el motor a partir de la ley vigente — no es
  // un dato de la organización (ver spec §1). El valor de la hora ordinaria
  // se fija una sola vez, con la cuota del mes de creación; cambiar el
  // salario después queda para un plan futuro (no hay ruta de edición).
  const cuota = cuotaMensual(hoy.getUTCMonth() + 1, hoy.getUTCFullYear());
  const valorHoraOrdinaria = Math.round((salarioMensual / cuota) * 100) / 100;
  const vigenteDesde = hoy.toISOString().slice(0, 10);

  const { error: politicaError } = await supabase.from('work_policies').insert({
    org_id: orgId,
    vigente_desde: vigenteDesde,
    dias_semana: diasSemana,
    descuento_almuerzo: descuentoAlmuerzo,
    valor_hora_ordinaria: valorHoraOrdinaria,
  });
  if (politicaError) {
    console.error('Error al insertar la política laboral:', politicaError);
    return NextResponse.json({ error: 'No se pudo crear la organización' }, { status: 400 });
  }

  return NextResponse.json({ id: orgId, nombre }, { status: 201 });
}
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @crono/web run test`
Expected: PASS

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 5: Ampliar el formulario de creación de organización**

En `apps/web/app/dashboard/page.tsx`, agregar el estado de los 3 campos nuevos junto a los existentes:

```tsx
  const [nombreNuevaOrg, setNombreNuevaOrg] = useState('');
  const [salarioMensual, setSalarioMensual] = useState('');
  const [diasSemana, setDiasSemana] = useState('6');
  const [descuentoAlmuerzo, setDescuentoAlmuerzo] = useState(true);
```

Cambiar el body del `fetch` dentro de `crearOrganizacion`:

```tsx
        body: JSON.stringify({
          nombre: nombreNuevaOrg,
          salarioMensual: Number(salarioMensual),
          diasSemana: Number(diasSemana),
          descuentoAlmuerzo,
        }),
```

Y limpiar los 3 campos nuevos junto con `nombreNuevaOrg` tras un envío exitoso:

```tsx
      setNombreNuevaOrg('');
      setSalarioMensual('');
      setDiasSemana('6');
      setDescuentoAlmuerzo(true);
      await cargarMe();
```

Agregar los 3 campos al formulario, dentro del `<form onSubmit={crearOrganizacion}>`, antes del botón:

```tsx
        <label>
          Salario mensual (pesos)
          <input
            type="number"
            min="1"
            value={salarioMensual}
            onChange={(e) => setSalarioMensual(e.target.value)}
            required
          />
        </label>
        <label>
          Días laborales por semana
          <input
            type="number"
            min="1"
            max="7"
            value={diasSemana}
            onChange={(e) => setDiasSemana(e.target.value)}
            required
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={descuentoAlmuerzo}
            onChange={(e) => setDescuentoAlmuerzo(e.target.checked)}
          />
          Descontar la hora de almuerzo
        </label>
```

- [ ] **Step 6: Verificar que compila**

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso (esta página no tiene prueba automatizada, es capa de presentación)

- [ ] **Step 7: Commit**

```bash
git add apps/web/app/api/organizations/route.ts apps/web/app/dashboard/page.tsx apps/web/test/organizations-policy.test.ts
git commit -m "feat(web): crear organización también crea su primera política laboral"
```

---

## Task 2: `POST /api/time-entries/marcar` — el empleado ficha

**Files:**
- Create: `apps/web/app/api/time-entries/marcar/route.ts`
- Test: `apps/web/test/time-entries-marcar.test.ts`

**Interfaces:**
- Consumes: `crearClienteServidor` (`apps/web/lib/supabase/server.ts`).
- Produces: `POST /api/time-entries/marcar` — body `{ orgId: string, tipo: 'ingreso'|'salida_almuerzo'|'regreso_almuerzo'|'salida' }`, devuelve la fila de `time_entries` del día actualizada (`{ id, org_id, employee_id, fecha, ingreso, salida_almuerzo, regreso_almuerzo, salida, origen, estado }`) con 200, o 400/401/403.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/time-entries-marcar.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteDeServicio } from './helpers';
import type { UsuarioDePrueba } from './helpers';

let cookieJar: { name: string; value: string }[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: (name: string, value: string) => {
      cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
    },
  }),
}));

const { POST } = await import('../app/api/time-entries/marcar/route');

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

async function iniciarSesionEnCookieJar(email: string, password: string): Promise<void> {
  cookieJar = [];
  const cliente = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieJar,
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value }) => {
          cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
        });
      },
    },
  });
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`No se pudo iniciar sesión en el jar de cookies: ${error.message}`);
  }
}

function peticionMarcar(body: unknown): Request {
  return new Request('http://localhost/api/time-entries/marcar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function crearOrgConEmpleado() {
  const servicio = clienteDeServicio();
  const owner = await crearUsuarioDePrueba();
  const empleadoUsuario = await crearUsuarioDePrueba();
  const orgId = randomUUID();
  await servicio.from('organizations').insert({ id: orgId, nombre: 'Empresa de fichaje' });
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

describe('POST /api/time-entries/marcar', () => {
  it('un empleado marca ingreso, salida a almuerzo, regreso, y salida en orden', async () => {
    const { owner, empleadoUsuario, orgId, employeeId } = await crearOrgConEmpleado();
    try {
      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      const respuestaIngreso = await POST(peticionMarcar({ orgId, tipo: 'ingreso' }));
      expect(respuestaIngreso.status).toBe(200);
      const filaIngreso = await respuestaIngreso.json();
      expect(filaIngreso.ingreso).not.toBeNull();
      expect(filaIngreso.employee_id).toBe(employeeId);

      const respuestaSalidaAlmuerzo = await POST(peticionMarcar({ orgId, tipo: 'salida_almuerzo' }));
      expect(respuestaSalidaAlmuerzo.status).toBe(200);

      const respuestaRegreso = await POST(peticionMarcar({ orgId, tipo: 'regreso_almuerzo' }));
      expect(respuestaRegreso.status).toBe(200);

      const respuestaSalida = await POST(peticionMarcar({ orgId, tipo: 'salida' }));
      expect(respuestaSalida.status).toBe(200);
      const filaFinal = await respuestaSalida.json();
      expect(filaFinal.salida).not.toBeNull();
      expect(filaFinal.salida_almuerzo).not.toBeNull();
      expect(filaFinal.regreso_almuerzo).not.toBeNull();
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('rechaza marcar salida antes de marcar ingreso', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      const respuesta = await POST(peticionMarcar({ orgId, tipo: 'salida' }));
      expect(respuesta.status).toBe(400);
      const datos = await respuesta.json();
      expect(datos.error).toContain('ingreso');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('rechaza marcar el mismo campo dos veces', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      await POST(peticionMarcar({ orgId, tipo: 'ingreso' }));
      const segundaVez = await POST(peticionMarcar({ orgId, tipo: 'ingreso' }));
      expect(segundaVez.status).toBe(400);
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('rechaza marcar salida si el almuerzo quedó a medias', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      await POST(peticionMarcar({ orgId, tipo: 'ingreso' }));
      await POST(peticionMarcar({ orgId, tipo: 'salida_almuerzo' }));
      const respuesta = await POST(peticionMarcar({ orgId, tipo: 'salida' }));
      expect(respuesta.status).toBe(400);
      const datos = await respuesta.json();
      expect(datos.error).toContain('regreso');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/web run test`
Expected: FAIL — `Cannot find module '../app/api/time-entries/marcar/route'`

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/app/api/time-entries/marcar/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';

const OFFSET_COLOMBIA_MINUTOS = -300;
const TIPOS_VALIDOS = ['ingreso', 'salida_almuerzo', 'regreso_almuerzo', 'salida'] as const;
type Tipo = (typeof TIPOS_VALIDOS)[number];

interface EstadoDelDia {
  ingreso: string | null;
  salida_almuerzo: string | null;
  regreso_almuerzo: string | null;
  salida: string | null;
}

function fechaHoyColombia(ahora: Date): string {
  // El "día" del empleado es el día en Colombia, no el día en UTC — a las
  // 11pm en Bogotá todavía faltan 5 horas para que cambie el día en UTC.
  const local = new Date(ahora.getTime() + OFFSET_COLOMBIA_MINUTOS * 60000);
  return local.toISOString().slice(0, 10);
}

function validar(tipo: Tipo, actual: EstadoDelDia): string | null {
  switch (tipo) {
    case 'ingreso':
      return actual.ingreso ? 'Ya marcaste tu ingreso hoy' : null;
    case 'salida_almuerzo':
      if (!actual.ingreso) return 'Debes marcar tu ingreso primero';
      if (actual.salida_almuerzo) return 'Ya marcaste tu salida a almuerzo hoy';
      if (actual.salida) return 'Ya marcaste tu salida del día';
      return null;
    case 'regreso_almuerzo':
      if (!actual.salida_almuerzo) return 'Debes marcar tu salida a almuerzo primero';
      if (actual.regreso_almuerzo) return 'Ya marcaste tu regreso de almuerzo hoy';
      return null;
    case 'salida':
      if (!actual.ingreso) return 'Debes marcar tu ingreso primero';
      if (actual.salida) return 'Ya marcaste tu salida hoy';
      if (actual.salida_almuerzo && !actual.regreso_almuerzo) {
        return 'Debes marcar tu regreso de almuerzo primero';
      }
      return null;
  }
}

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
  const orgId = typeof body?.orgId === 'string' ? body.orgId : '';
  const tipo = typeof body?.tipo === 'string' ? body.tipo : '';
  if (!orgId || !TIPOS_VALIDOS.includes(tipo as Tipo)) {
    return NextResponse.json({ error: 'orgId y tipo son obligatorios' }, { status: 400 });
  }

  const { data: membresia, error: membresiaError } = await supabase
    .from('memberships')
    .select('employee_id')
    .eq('user_id', user.id)
    .eq('org_id', orgId)
    .maybeSingle();
  if (membresiaError || !membresia?.employee_id) {
    return NextResponse.json(
      { error: 'No tienes un registro de empleado en esta organización' },
      { status: 403 }
    );
  }
  const employeeId = membresia.employee_id;

  const ahora = new Date();
  const fecha = fechaHoyColombia(ahora);
  const horaServidor = ahora.toISOString();

  const { data: filaExistente, error: filaError } = await supabase
    .from('time_entries')
    .select('ingreso, salida_almuerzo, regreso_almuerzo, salida')
    .eq('employee_id', employeeId)
    .eq('fecha', fecha)
    .maybeSingle();
  if (filaError) {
    console.error('Error consultando el fichaje de hoy:', filaError);
    return NextResponse.json({ error: 'No se pudo marcar la jornada' }, { status: 400 });
  }

  const actual: EstadoDelDia = filaExistente ?? {
    ingreso: null,
    salida_almuerzo: null,
    regreso_almuerzo: null,
    salida: null,
  };

  const errorValidacion = validar(tipo as Tipo, actual);
  if (errorValidacion) {
    return NextResponse.json({ error: errorValidacion }, { status: 400 });
  }

  const { data: filaActualizada, error: upsertError } = await supabase
    .from('time_entries')
    .upsert(
      { org_id: orgId, employee_id: employeeId, fecha, [tipo]: horaServidor },
      { onConflict: 'employee_id,fecha' }
    )
    .select()
    .single();
  if (upsertError) {
    console.error('Error marcando la jornada:', upsertError);
    return NextResponse.json({ error: 'No se pudo marcar la jornada' }, { status: 400 });
  }

  return NextResponse.json(filaActualizada);
}
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 4 pruebas nuevas pasando, ninguna existente rota

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/api/time-entries/marcar apps/web/test/time-entries-marcar.test.ts
git commit -m "feat(web): POST /api/time-entries/marcar — el empleado ficha su jornada"
```

---

## Task 3: `GET`/`PUT /api/time-entries` — lista y corrección del owner

**Files:**
- Create: `apps/web/app/api/time-entries/route.ts`
- Test: `apps/web/test/time-entries.test.ts`

**Interfaces:**
- Consumes: `crearClienteServidor` (`apps/web/lib/supabase/server.ts`).
- Produces:
  - `GET /api/time-entries?orgId=<uuid>&mes=<1-12>&anio=<yyyy>` — `{ entries: [{ id, org_id, employee_id, fecha, ingreso, salida_almuerzo, regreso_almuerzo, salida, origen, estado }] }`, alcance decidido por RLS (owner/admin ven todos, empleado ve solo lo propio).
  - `PUT /api/time-entries` — body `{ orgId, employeeId, fecha, ingreso, salidaAlmuerzo, regresoAlmuerzo, salida }` (los 4 campos de hora aceptan `string | null`), solo owner/admin; upsert por `(employee_id, fecha)`; devuelve la fila actualizada; escribe `audit_log`.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/time-entries.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import {
  crearUsuarioDePrueba,
  borrarUsuarioDePrueba,
  clienteComoUsuario,
  clienteDeServicio,
} from './helpers';
import type { UsuarioDePrueba } from './helpers';

describe('listar fichajes de una organización (tabla, vía RLS)', () => {
  it('el owner ve todos los fichajes; el empleado solo los propios', async () => {
    const owner = await crearUsuarioDePrueba();
    const empleadoUsuario = await crearUsuarioDePrueba();
    const servicio = clienteDeServicio();
    try {
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa con fichajes' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });

      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada uno' });
      await servicio.from('memberships').insert({
        user_id: empleadoUsuario.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: employeeId,
      });

      const otroEmployeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: otroEmployeeId, org_id: orgId, nombre: 'Empleada dos' });

      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-01',
        ingreso: '2026-08-01T07:00:00-05:00',
        salida: '2026-08-01T16:00:00-05:00',
      });
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: otroEmployeeId,
        fecha: '2026-08-01',
        ingreso: '2026-08-01T07:00:00-05:00',
        salida: '2026-08-01T16:00:00-05:00',
      });

      const { data: comoOwner, error: errorOwner } = await clienteOwner
        .from('time_entries')
        .select('employee_id')
        .eq('org_id', orgId)
        .eq('fecha', '2026-08-01');
      expect(errorOwner).toBeNull();
      expect(comoOwner).toHaveLength(2);

      const clienteEmpleado = await clienteComoUsuario(empleadoUsuario.email, empleadoUsuario.password);
      const { data: comoEmpleado, error: errorEmpleado } = await clienteEmpleado
        .from('time_entries')
        .select('employee_id')
        .eq('org_id', orgId)
        .eq('fecha', '2026-08-01');
      expect(errorEmpleado).toBeNull();
      expect(comoEmpleado).toEqual([{ employee_id: employeeId }]);
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });
});

let cookieJar: { name: string; value: string }[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: (name: string, value: string) => {
      cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
    },
  }),
}));

const { PUT } = await import('../app/api/time-entries/route');

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

async function iniciarSesionEnCookieJar(email: string, password: string): Promise<void> {
  cookieJar = [];
  const cliente = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieJar,
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value }) => {
          cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
        });
      },
    },
  });
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`No se pudo iniciar sesión en el jar de cookies: ${error.message}`);
  }
}

function peticionCorregir(body: unknown): Request {
  return new Request('http://localhost/api/time-entries', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('PUT /api/time-entries (handler real)', () => {
  it('el owner corrige un fichaje y queda en audit_log', async () => {
    let owner: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      owner = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa a corregir' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada' });

      await iniciarSesionEnCookieJar(owner.email, owner.password);

      const respuesta = await PUT(
        peticionCorregir({
          orgId,
          employeeId,
          fecha: '2026-08-05',
          ingreso: '2026-08-05T07:00:00-05:00',
          salidaAlmuerzo: null,
          regresoAlmuerzo: null,
          salida: '2026-08-05T16:00:00-05:00',
        })
      );
      expect(respuesta.status).toBe(200);
      const fila = await respuesta.json();
      expect(fila.ingreso).toContain('2026-08-05');

      const { data: bitacora, error } = await servicio
        .from('audit_log')
        .select('entidad, entidad_id, despues, actor')
        .eq('org_id', orgId)
        .eq('entidad', 'time_entries')
        .single();
      expect(error).toBeNull();
      expect(bitacora?.actor).toBe(owner.id);
      expect(bitacora?.entidad_id).toBe(fila.id);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('un empleado (no owner ni admin) no puede corregir fichajes', async () => {
    let owner: UsuarioDePrueba | undefined;
    let empleadoUsuario: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      owner = await crearUsuarioDePrueba();
      empleadoUsuario = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada' });
      await servicio.from('memberships').insert({
        user_id: empleadoUsuario.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: employeeId,
      });

      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      const respuesta = await PUT(
        peticionCorregir({
          orgId,
          employeeId,
          fecha: '2026-08-05',
          ingreso: '2026-08-05T07:00:00-05:00',
          salidaAlmuerzo: null,
          regresoAlmuerzo: null,
          salida: '2026-08-05T16:00:00-05:00',
        })
      );
      expect(respuesta.status).toBe(403);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (empleadoUsuario) await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/web run test`
Expected: FAIL — `Cannot find module '../app/api/time-entries/route'` (la prueba de RLS con la tabla directa ya pasaría; la que importa el handler no)

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/app/api/time-entries/route.ts`:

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
  const mes = Number(searchParams.get('mes'));
  const anio = Number(searchParams.get('anio'));
  if (!orgId || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(anio)) {
    return NextResponse.json({ error: 'orgId, mes y anio son obligatorios' }, { status: 400 });
  }

  const desde = `${anio}-${String(mes).padStart(2, '0')}-01`;
  const diasEnMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const hasta = `${anio}-${String(mes).padStart(2, '0')}-${String(diasEnMes).padStart(2, '0')}`;

  const { data: entries, error } = await supabase
    .from('time_entries')
    .select(
      'id, org_id, employee_id, fecha, ingreso, salida_almuerzo, regreso_almuerzo, salida, origen, estado'
    )
    .eq('org_id', orgId)
    .gte('fecha', desde)
    .lte('fecha', hasta)
    .order('fecha');
  if (error) {
    console.error('Error listando fichajes:', error);
    return NextResponse.json({ error: 'No se pudo consultar los fichajes' }, { status: 400 });
  }

  return NextResponse.json({ entries });
}

export async function PUT(request: Request) {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === 'string' ? body.orgId : '';
  const employeeId = typeof body?.employeeId === 'string' ? body.employeeId : '';
  const fecha = typeof body?.fecha === 'string' ? body.fecha : '';
  if (!orgId || !employeeId || !fecha) {
    return NextResponse.json(
      { error: 'orgId, employeeId y fecha son obligatorios' },
      { status: 400 }
    );
  }

  // Precondición de autorización a nivel de ruta: RLS técnicamente le
  // permitiría a un empleado corregir su propia fila en borrador, pero la
  // corrección manual (sin la validación secuencial de /marcar) es
  // intencionalmente solo para owner/admin — ver spec §6.
  const { data: membresiaSolicitante } = await supabase
    .from('memberships')
    .select('rol')
    .eq('user_id', user.id)
    .eq('org_id', orgId)
    .maybeSingle();
  if (!membresiaSolicitante || !['owner', 'admin'].includes(membresiaSolicitante.rol)) {
    return NextResponse.json(
      { error: 'No tienes permiso para corregir fichajes en esta organización' },
      { status: 403 }
    );
  }

  const ingreso = typeof body?.ingreso === 'string' ? body.ingreso : null;
  const salidaAlmuerzo = typeof body?.salidaAlmuerzo === 'string' ? body.salidaAlmuerzo : null;
  const regresoAlmuerzo = typeof body?.regresoAlmuerzo === 'string' ? body.regresoAlmuerzo : null;
  const salida = typeof body?.salida === 'string' ? body.salida : null;

  const { data: existente } = await supabase
    .from('time_entries')
    .select('id, ingreso, salida_almuerzo, regreso_almuerzo, salida')
    .eq('employee_id', employeeId)
    .eq('fecha', fecha)
    .maybeSingle();

  const { data: actualizada, error: upsertError } = await supabase
    .from('time_entries')
    .upsert(
      {
        org_id: orgId,
        employee_id: employeeId,
        fecha,
        ingreso,
        salida_almuerzo: salidaAlmuerzo,
        regreso_almuerzo: regresoAlmuerzo,
        salida,
      },
      { onConflict: 'employee_id,fecha' }
    )
    .select()
    .single();
  if (upsertError) {
    console.error('Error corrigiendo el fichaje:', upsertError);
    return NextResponse.json({ error: 'No se pudo corregir el fichaje' }, { status: 400 });
  }

  // Bitácora inmutable de la corrección — qué había antes (o nada, si el
  // día no existía) y qué quedó después, igual que ya hace el módulo
  // original de Fénix. Si esto falla no se revierte la corrección (ya
  // aplicada y correcta): se registra el fallo y se sigue.
  const { error: auditError } = await supabase.from('audit_log').insert({
    org_id: orgId,
    entidad: 'time_entries',
    entidad_id: actualizada.id,
    antes: existente ?? null,
    despues: actualizada,
    actor: user.id,
  });
  if (auditError) {
    console.error('Error registrando la bitácora del fichaje:', auditError);
  }

  return NextResponse.json(actualizada);
}
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 3 pruebas nuevas pasando, ninguna existente rota

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/api/time-entries/route.ts apps/web/test/time-entries.test.ts
git commit -m "feat(web): GET/PUT /api/time-entries — listar fichajes y corrección auditada del owner"
```

---

## Task 4: Página de fichaje del empleado (`/bienvenida`)

**Files:**
- Modify: `apps/web/app/bienvenida/page.tsx`

**Interfaces:**
- Consumes: `GET /api/time-entries?orgId=&mes=&anio=` (Task 3), `POST /api/time-entries/marcar` (Task 2).
- Produces: la página `/bienvenida` gana 4 botones de fichaje — no tiene prueba automatizada (capa de presentación); se verifica a mano en la Task 8.

**Nota de alcance:** se asume una sola organización por empleado (ver spec §2) — se usa la primera membresía de la lista.

- [ ] **Step 1: Escribir la página**

Reemplazar el contenido de `apps/web/app/bienvenida/page.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

interface Membresia {
  org_id: string;
  rol: string;
  organizations: { nombre: string } | null;
}

interface Fichaje {
  id: string;
  fecha: string;
  ingreso: string | null;
  salida_almuerzo: string | null;
  regreso_almuerzo: string | null;
  salida: string | null;
}

type TipoMarca = 'ingreso' | 'salida_almuerzo' | 'regreso_almuerzo' | 'salida';

function fechaHoyColombia(): string {
  const OFFSET_COLOMBIA_MINUTOS = -300;
  const local = new Date(Date.now() + OFFSET_COLOMBIA_MINUTOS * 60000);
  return local.toISOString().slice(0, 10);
}

export default function BienvenidaPage() {
  const router = useRouter();
  const [membresias, setMembresias] = useState<Membresia[] | null>(null);
  const [fichajeHoy, setFichajeHoy] = useState<Fichaje | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marcando, setMarcando] = useState(false);

  const orgId = membresias?.[0]?.org_id;

  async function cargarFichajeHoy(orgIdActual: string) {
    const hoy = fechaHoyColombia();
    const [anio, mes] = hoy.split('-').map(Number);
    const respuesta = await fetch(`/api/time-entries?orgId=${orgIdActual}&mes=${mes}&anio=${anio}`);
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      setError(datos?.error ?? 'No se pudo consultar el fichaje de hoy');
      return;
    }
    const filas: Fichaje[] = datos?.entries ?? [];
    setFichajeHoy(filas.find((f) => f.fecha === hoy) ?? null);
  }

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
      if (lista[0]?.org_id) {
        await cargarFichajeHoy(lista[0].org_id);
      }
    }
    cargarMe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  async function marcar(tipo: TipoMarca) {
    if (!orgId) return;
    setError(null);
    setMarcando(true);
    try {
      const respuesta = await fetch('/api/time-entries/marcar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orgId, tipo }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo marcar la jornada');
        return;
      }
      setFichajeHoy(datos);
    } finally {
      setMarcando(false);
    }
  }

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
          .
        </p>
      )}
      {orgId && (
        <section>
          <h2>Jornada de hoy</h2>
          <p>Ingreso: {fichajeHoy?.ingreso ?? '—'}</p>
          <p>Salida a almuerzo: {fichajeHoy?.salida_almuerzo ?? '—'}</p>
          <p>Regreso de almuerzo: {fichajeHoy?.regreso_almuerzo ?? '—'}</p>
          <p>Salida: {fichajeHoy?.salida ?? '—'}</p>
          <button onClick={() => marcar('ingreso')} disabled={marcando || !!fichajeHoy?.ingreso}>
            Marcar ingreso
          </button>
          <button
            onClick={() => marcar('salida_almuerzo')}
            disabled={
              marcando ||
              !fichajeHoy?.ingreso ||
              !!fichajeHoy?.salida_almuerzo ||
              !!fichajeHoy?.salida
            }
          >
            Marcar salida a almuerzo
          </button>
          <button
            onClick={() => marcar('regreso_almuerzo')}
            disabled={marcando || !fichajeHoy?.salida_almuerzo || !!fichajeHoy?.regreso_almuerzo}
          >
            Marcar regreso de almuerzo
          </button>
          <button
            onClick={() => marcar('salida')}
            disabled={
              marcando ||
              !fichajeHoy?.ingreso ||
              !!fichajeHoy?.salida ||
              (!!fichajeHoy?.salida_almuerzo && !fichajeHoy?.regreso_almuerzo)
            }
          >
            Marcar salida
          </button>
        </section>
      )}
    </main>
  );
}
```

- [ ] **Step 2: Verificar que las pruebas existentes siguen pasando y que compila**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — mismas pruebas de antes, esta tarea no toca `test/`

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 3: Commit**

```bash
git add apps/web/app/bienvenida/page.tsx
git commit -m "feat(web): el empleado ficha su jornada desde /bienvenida"
```

---

## Task 5: `cerrarPeriodo` — el módulo de orquestación

**Files:**
- Create: `apps/web/lib/periods/cerrarPeriodo.ts`
- Test: `apps/web/test/cerrar-periodo.test.ts`

**Interfaces:**
- Consumes: `cuotaMensual`, `liquidarJornada`, `liquidarPeriodo`, `obtenerTasaVigente`, `TASAS_COLOMBIA` y los tipos `MarcasJornada`, `Festivo`, `PoliticaLaboral`, `ResultadoLiquidacionPeriodo` (`@crono/domain`).
- Produces: `cerrarPeriodo(supabase: SupabaseClient, orgId: string, mes: number, anio: number, actorId: string): Promise<ResultadoCierrePeriodo[]>`, donde `ResultadoCierrePeriodo = { employeeId: string, resultado: ResultadoLiquidacionPeriodo, diasIncompletos: string[] }`. Usado por la Task 6.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/cerrar-periodo.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cerrarPeriodo } from '../lib/periods/cerrarPeriodo';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario, clienteDeServicio } from './helpers';
import type { UsuarioDePrueba } from './helpers';

describe('cerrarPeriodo', () => {
  it('liquida a los empleados con días completos y excluye los incompletos', async () => {
    let owner: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      owner = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa a cerrar' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      await clienteOwner.from('work_policies').insert({
        org_id: orgId,
        vigente_desde: '2026-08-01',
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: 10000,
      });

      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada completa' });

      // Un día completo, normal, entre semana.
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-03',
        ingreso: '2026-08-03T07:00:00-05:00',
        salida_almuerzo: '2026-08-03T12:00:00-05:00',
        regreso_almuerzo: '2026-08-03T13:00:00-05:00',
        salida: '2026-08-03T16:00:00-05:00',
      });
      // Un día incompleto: marcó ingreso, nunca marcó salida.
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-04',
        ingreso: '2026-08-04T07:00:00-05:00',
      });

      const resultados = await cerrarPeriodo(clienteOwner, orgId, 8, 2026, owner.id);
      expect(resultados).toHaveLength(1);
      const [resultadoEmpleado] = resultados;
      expect(resultadoEmpleado.employeeId).toBe(employeeId);
      expect(resultadoEmpleado.diasIncompletos).toEqual(['2026-08-04']);
      expect(resultadoEmpleado.resultado.valorPesos.total).toBeGreaterThan(0);

      const { data: periodo } = await servicio
        .from('periods')
        .select('id, estado, cerrado_por')
        .eq('org_id', orgId)
        .eq('mes', 8)
        .eq('anio', 2026)
        .single();
      expect(periodo?.estado).toBe('cerrado');
      expect(periodo?.cerrado_por).toBe(owner.id);

      const { data: resumen } = await servicio
        .from('period_summaries')
        .select('cuota_horas, valor_pesos')
        .eq('org_id', orgId)
        .eq('employee_id', employeeId)
        .single();
      expect(resumen?.valor_pesos.total).toBe(resultadoEmpleado.resultado.valorPesos.total);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('cerrar dos veces recalcula en vez de duplicar', async () => {
    let owner: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      owner = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa a recerrar' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      await clienteOwner.from('work_policies').insert({
        org_id: orgId,
        vigente_desde: '2026-08-01',
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: 10000,
      });

      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada a corregir' });
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-03',
        ingreso: '2026-08-03T07:00:00-05:00',
        salida: '2026-08-03T15:00:00-05:00',
      });

      await cerrarPeriodo(clienteOwner, orgId, 8, 2026, owner.id);

      // Se corrige la salida y se vuelve a cerrar.
      await clienteOwner
        .from('time_entries')
        .update({ salida: '2026-08-03T16:00:00-05:00' })
        .eq('employee_id', employeeId)
        .eq('fecha', '2026-08-03');
      await cerrarPeriodo(clienteOwner, orgId, 8, 2026, owner.id);

      const { data: periodos } = await servicio
        .from('periods')
        .select('id')
        .eq('org_id', orgId)
        .eq('mes', 8)
        .eq('anio', 2026);
      expect(periodos).toHaveLength(1);

      const { data: resumenes } = await servicio
        .from('period_summaries')
        .select('id')
        .eq('org_id', orgId)
        .eq('employee_id', employeeId);
      expect(resumenes).toHaveLength(1);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/web run test`
Expected: FAIL — `Cannot find module '../lib/periods/cerrarPeriodo'`

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/lib/periods/cerrarPeriodo.ts`:

```typescript
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  liquidarJornada,
  liquidarPeriodo,
  obtenerTasaVigente,
  TASAS_COLOMBIA,
  type Festivo,
  type MarcasJornada,
  type PoliticaLaboral,
  type ResultadoLiquidacionPeriodo,
} from '@crono/domain';

const OFFSET_COLOMBIA_MINUTOS = -300;

export interface ResultadoCierrePeriodo {
  employeeId: string;
  resultado: ResultadoLiquidacionPeriodo;
  diasIncompletos: string[];
}

interface FilaTimeEntry {
  fecha: string;
  ingreso: string | null;
  salida_almuerzo: string | null;
  regreso_almuerzo: string | null;
  salida: string | null;
}

function primerYUltimoDia(mes: number, anio: number): { desde: string; hasta: string } {
  const desde = `${anio}-${String(mes).padStart(2, '0')}-01`;
  const diasEnMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const hasta = `${anio}-${String(mes).padStart(2, '0')}-${String(diasEnMes).padStart(2, '0')}`;
  return { desde, hasta };
}

/**
 * Cierra un periodo: liquida a cada empleado activo de la organización con
 * el motor real de packages/domain, excluyendo los días que no se puedan
 * liquidar (falta ingreso/salida, orden cronológico incorrecto, jornada
 * fuera de rango, etc.) en vez de fallar todo el cierre por un solo día
 * malo de un solo empleado — el motor mismo decide qué es válido, esta
 * función no reinventa esa lógica. Idempotente: se puede volver a llamar
 * (por ejemplo tras corregir un día) y recalcula/sobrescribe.
 */
export async function cerrarPeriodo(
  supabase: SupabaseClient,
  orgId: string,
  mes: number,
  anio: number,
  actorId: string
): Promise<ResultadoCierrePeriodo[]> {
  const { data: politicaFila, error: politicaError } = await supabase
    .from('work_policies')
    .select('dias_semana, descuento_almuerzo, valor_hora_ordinaria, vigente_desde, vigente_hasta')
    .eq('org_id', orgId)
    .order('vigente_desde', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (politicaError || !politicaFila) {
    throw new Error('La organización no tiene una política laboral configurada');
  }
  const politica: PoliticaLaboral = {
    orgId,
    vigenteDesde: politicaFila.vigente_desde,
    vigenteHasta: politicaFila.vigente_hasta,
    diasSemana: politicaFila.dias_semana,
    descuentoAlmuerzo: politicaFila.descuento_almuerzo,
    valorHoraOrdinaria: politicaFila.valor_hora_ordinaria,
  };

  const { desde, hasta } = primerYUltimoDia(mes, anio);

  const { data: festivosFilas, error: festivosError } = await supabase
    .from('holidays')
    .select('pais, fecha, nombre')
    .eq('pais', 'CO')
    .gte('fecha', desde)
    .lte('fecha', hasta);
  if (festivosError) {
    throw new Error('No se pudieron consultar los festivos del periodo');
  }
  const festivos: Festivo[] = (festivosFilas ?? []).map((f) => ({
    pais: f.pais,
    fecha: f.fecha,
    nombre: f.nombre,
  }));

  const { data: empleados, error: empleadosError } = await supabase
    .from('employees')
    .select('id')
    .eq('org_id', orgId)
    .eq('activo', true);
  if (empleadosError) {
    throw new Error('No se pudieron consultar los empleados de la organización');
  }

  const resultados: ResultadoCierrePeriodo[] = [];

  for (const empleado of empleados ?? []) {
    const { data: filas, error: filasError } = await supabase
      .from('time_entries')
      .select('fecha, ingreso, salida_almuerzo, regreso_almuerzo, salida')
      .eq('employee_id', empleado.id)
      .gte('fecha', desde)
      .lte('fecha', hasta);
    if (filasError) {
      throw new Error(`No se pudieron consultar los fichajes del empleado ${empleado.id}`);
    }

    const jornadas: MarcasJornada[] = [];
    const diasIncompletos: string[] = [];

    for (const fila of (filas ?? []) as FilaTimeEntry[]) {
      if (!fila.ingreso || !fila.salida) {
        diasIncompletos.push(fila.fecha);
        continue;
      }
      const marcas: MarcasJornada = {
        fecha: fila.fecha,
        ingreso: fila.ingreso,
        salidaAlmuerzo: fila.salida_almuerzo,
        regresoAlmuerzo: fila.regreso_almuerzo,
        salida: fila.salida,
      };
      try {
        const tasaDelDia = obtenerTasaVigente(fila.fecha, TASAS_COLOMBIA);
        liquidarJornada(marcas, tasaDelDia, festivos, OFFSET_COLOMBIA_MINUTOS, politica.descuentoAlmuerzo);
        jornadas.push(marcas);
      } catch {
        diasIncompletos.push(fila.fecha);
      }
    }

    const resultado = liquidarPeriodo({
      employeeId: empleado.id,
      mes,
      anio,
      jornadas,
      politica,
      festivos,
      utcOffsetMinutos: OFFSET_COLOMBIA_MINUTOS,
    });

    resultados.push({ employeeId: empleado.id, resultado, diasIncompletos });
  }

  const { data: periodoFila, error: periodoError } = await supabase
    .from('periods')
    .upsert(
      {
        org_id: orgId,
        mes,
        anio,
        estado: 'cerrado',
        cerrado_por: actorId,
        cerrado_en: new Date().toISOString(),
      },
      { onConflict: 'org_id,mes,anio' }
    )
    .select('id')
    .single();
  if (periodoError || !periodoFila) {
    throw new Error('No se pudo registrar el cierre del periodo');
  }

  for (const { employeeId, resultado } of resultados) {
    const { error: resumenError } = await supabase.from('period_summaries').upsert(
      {
        org_id: orgId,
        employee_id: employeeId,
        period_id: periodoFila.id,
        cuota_horas: resultado.cuotaHoras,
        minutos: resultado.minutos,
        valor_pesos: resultado.valorPesos,
      },
      { onConflict: 'employee_id,period_id' }
    );
    if (resumenError) {
      throw new Error(`No se pudo guardar el resumen del empleado ${employeeId}`);
    }
  }

  return resultados;
}
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 2 pruebas nuevas pasando, ninguna existente rota

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/periods apps/web/test/cerrar-periodo.test.ts
git commit -m "feat(web): cerrarPeriodo — orquesta la liquidación real por empleado"
```

---

## Task 6: Rutas de periodos

**Files:**
- Create: `apps/web/app/api/periods/close/route.ts`
- Create: `apps/web/app/api/periods/route.ts`
- Test: `apps/web/test/periods.test.ts`

**Interfaces:**
- Consumes: `cerrarPeriodo` (Task 5, `apps/web/lib/periods/cerrarPeriodo.ts`); `crearClienteServidor`.
- Produces:
  - `POST /api/periods/close` — body `{ orgId, mes, anio }`, solo owner/admin, devuelve `{ resultados: ResultadoCierrePeriodo[] }`.
  - `GET /api/periods?orgId=&mes=&anio=` — devuelve `{ periodo: {id, mes, anio, estado, cerrado_en} | null, resumenes: [{employee_id, cuota_horas, minutos, valor_pesos, employees: {nombre}}] }`.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `apps/web/test/periods.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';
import type { UsuarioDePrueba } from './helpers';

let cookieJar: { name: string; value: string }[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: (name: string, value: string) => {
      cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
    },
  }),
}));

const { POST: cerrar } = await import('../app/api/periods/close/route');
const { GET: obtenerPeriodo } = await import('../app/api/periods/route');

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

async function iniciarSesionEnCookieJar(email: string, password: string): Promise<void> {
  cookieJar = [];
  const cliente = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieJar,
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value }) => {
          cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
        });
      },
    },
  });
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`No se pudo iniciar sesión en el jar de cookies: ${error.message}`);
  }
}

function peticionCerrar(body: unknown): Request {
  return new Request('http://localhost/api/periods/close', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function peticionObtener(query: string): Request {
  return new Request(`http://localhost/api/periods?${query}`);
}

describe('POST /api/periods/close y GET /api/periods', () => {
  it('el owner cierra el periodo y luego lo puede consultar', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa con periodo' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      await clienteOwner.from('work_policies').insert({
        org_id: orgId,
        vigente_desde: '2026-08-01',
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: 10000,
      });
      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada' });
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-03',
        ingreso: '2026-08-03T07:00:00-05:00',
        salida: '2026-08-03T16:00:00-05:00',
      });

      await iniciarSesionEnCookieJar(owner.email, owner.password);

      const respuestaCierre = await cerrar(peticionCerrar({ orgId, mes: 8, anio: 2026 }));
      expect(respuestaCierre.status).toBe(200);
      const { resultados } = await respuestaCierre.json();
      expect(resultados).toHaveLength(1);

      const respuestaConsulta = await obtenerPeriodo(peticionObtener(`orgId=${orgId}&mes=8&anio=2026`));
      expect(respuestaConsulta.status).toBe(200);
      const { periodo, resumenes } = await respuestaConsulta.json();
      expect(periodo?.estado).toBe('cerrado');
      expect(resumenes).toHaveLength(1);
      expect(resumenes[0].employees?.nombre).toBe('Empleada');
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('un empleado no puede cerrar el periodo', async () => {
    let owner: UsuarioDePrueba | undefined;
    let empleadoUsuario: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      empleadoUsuario = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada' });
      // El owner ya tiene permiso para escribir memberships en su propia
      // organización (misma política RLS que usa la ruta real de invitar
      // empleados) — no hace falta el cliente de servicio para esto.
      await clienteOwner.from('memberships').insert({
        user_id: empleadoUsuario.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: employeeId,
      });

      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      const respuesta = await cerrar(peticionCerrar({ orgId, mes: 8, anio: 2026 }));
      expect(respuesta.status).toBe(403);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (empleadoUsuario) await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/web run test`
Expected: FAIL — `Cannot find module '../app/api/periods/close/route'`

- [ ] **Step 3: Escribir la implementación**

Crear `apps/web/app/api/periods/close/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';
import { cerrarPeriodo } from '@/lib/periods/cerrarPeriodo';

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
  const orgId = typeof body?.orgId === 'string' ? body.orgId : '';
  const mes = typeof body?.mes === 'number' ? body.mes : NaN;
  const anio = typeof body?.anio === 'number' ? body.anio : NaN;
  if (!orgId || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(anio)) {
    return NextResponse.json({ error: 'orgId, mes y anio son obligatorios' }, { status: 400 });
  }

  const { data: membresia } = await supabase
    .from('memberships')
    .select('rol')
    .eq('user_id', user.id)
    .eq('org_id', orgId)
    .maybeSingle();
  if (!membresia || !['owner', 'admin'].includes(membresia.rol)) {
    return NextResponse.json(
      { error: 'No tienes permiso para cerrar periodos en esta organización' },
      { status: 403 }
    );
  }

  try {
    const resultados = await cerrarPeriodo(supabase, orgId, mes, anio, user.id);
    return NextResponse.json({ resultados });
  } catch (error) {
    console.error('Error cerrando el periodo:', error);
    return NextResponse.json({ error: 'No se pudo cerrar el periodo' }, { status: 400 });
  }
}
```

Crear `apps/web/app/api/periods/route.ts`:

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
  const mes = Number(searchParams.get('mes'));
  const anio = Number(searchParams.get('anio'));
  if (!orgId || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(anio)) {
    return NextResponse.json({ error: 'orgId, mes y anio son obligatorios' }, { status: 400 });
  }

  const { data: periodo, error: periodoError } = await supabase
    .from('periods')
    .select('id, mes, anio, estado, cerrado_en')
    .eq('org_id', orgId)
    .eq('mes', mes)
    .eq('anio', anio)
    .maybeSingle();
  if (periodoError) {
    console.error('Error consultando el periodo:', periodoError);
    return NextResponse.json({ error: 'No se pudo consultar el periodo' }, { status: 400 });
  }
  if (!periodo) {
    return NextResponse.json({ periodo: null, resumenes: [] });
  }

  const { data: resumenes, error: resumenesError } = await supabase
    .from('period_summaries')
    .select('employee_id, cuota_horas, minutos, valor_pesos, employees(nombre)')
    .eq('period_id', periodo.id);
  if (resumenesError) {
    console.error('Error consultando los resúmenes del periodo:', resumenesError);
    return NextResponse.json({ error: 'No se pudo consultar el periodo' }, { status: 400 });
  }

  return NextResponse.json({ periodo, resumenes });
}
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — 2 pruebas nuevas pasando, ninguna existente rota

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/api/periods apps/web/test/periods.test.ts
git commit -m "feat(web): POST /api/periods/close y GET /api/periods"
```

---

## Task 7: Página de periodos del owner

**Files:**
- Create: `apps/web/app/dashboard/periodos/[orgId]/page.tsx`
- Modify: `apps/web/app/dashboard/page.tsx`

**Interfaces:**
- Consumes: `GET /api/employees` (ya existe), `GET /api/periods` (Task 6), `POST /api/periods/close` (Task 6), `PUT /api/time-entries` (Task 3).
- Produces: la página `/dashboard/periodos/[orgId]` — no tiene prueba automatizada; se verifica a mano en la Task 8.

- [ ] **Step 1: Escribir la página**

Crear `apps/web/app/dashboard/periodos/[orgId]/page.tsx`:

```tsx
'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';

interface Empleado {
  id: string;
  nombre: string;
  email: string | null;
  activo: boolean;
}

interface Resumen {
  employee_id: string;
  cuota_horas: number;
  minutos: Record<string, number>;
  valor_pesos: Record<string, number>;
  employees: { nombre: string } | null;
}

interface ResultadoCierre {
  employeeId: string;
  resultado: {
    cuotaHoras: number;
    minutos: Record<string, number>;
    valorPesos: Record<string, number>;
  };
  diasIncompletos: string[];
}

function conOffsetColombia(valor: string): string | null {
  return valor ? `${valor}:00-05:00` : null;
}

export default function PeriodosPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;

  const hoy = new Date();
  const [mes, setMes] = useState(hoy.getUTCMonth() + 1);
  const [anio, setAnio] = useState(hoy.getUTCFullYear());
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [resumenes, setResumenes] = useState<Resumen[]>([]);
  const [resultadosCierre, setResultadosCierre] = useState<ResultadoCierre[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [cerrando, setCerrando] = useState(false);

  const [empleadoIdEdicion, setEmpleadoIdEdicion] = useState('');
  const [fechaEdicion, setFechaEdicion] = useState('');
  const [ingresoEdicion, setIngresoEdicion] = useState('');
  const [salidaAlmuerzoEdicion, setSalidaAlmuerzoEdicion] = useState('');
  const [regresoAlmuerzoEdicion, setRegresoAlmuerzoEdicion] = useState('');
  const [salidaEdicion, setSalidaEdicion] = useState('');
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);

  async function cargarDatos() {
    setError(null);
    setCargando(true);
    setResultadosCierre(null);
    try {
      const [respuestaEmpleados, respuestaPeriodo] = await Promise.all([
        fetch(`/api/employees?orgId=${orgId}`),
        fetch(`/api/periods?orgId=${orgId}&mes=${mes}&anio=${anio}`),
      ]);
      const datosEmpleados = await respuestaEmpleados.json().catch(() => null);
      const datosPeriodo = await respuestaPeriodo.json().catch(() => null);
      if (!respuestaEmpleados.ok || !respuestaPeriodo.ok) {
        setError(datosEmpleados?.error ?? datosPeriodo?.error ?? 'No se pudo cargar el periodo');
        return;
      }
      setEmpleados(datosEmpleados?.employees ?? []);
      setResumenes(datosPeriodo?.resumenes ?? []);
    } finally {
      setCargando(false);
    }
  }

  async function cerrarPeriodoActual() {
    setError(null);
    setCerrando(true);
    try {
      const respuesta = await fetch('/api/periods/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orgId, mes, anio }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo cerrar el periodo');
        return;
      }
      setResultadosCierre(datos?.resultados ?? []);
      await cargarDatos();
    } finally {
      setCerrando(false);
    }
  }

  async function guardarEdicion(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    setGuardandoEdicion(true);
    try {
      const respuesta = await fetch('/api/time-entries', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgId,
          employeeId: empleadoIdEdicion,
          fecha: fechaEdicion,
          ingreso: conOffsetColombia(ingresoEdicion),
          salidaAlmuerzo: conOffsetColombia(salidaAlmuerzoEdicion),
          regresoAlmuerzo: conOffsetColombia(regresoAlmuerzoEdicion),
          salida: conOffsetColombia(salidaEdicion),
        }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo corregir el fichaje');
        return;
      }
      setFechaEdicion('');
      setIngresoEdicion('');
      setSalidaAlmuerzoEdicion('');
      setRegresoAlmuerzoEdicion('');
      setSalidaEdicion('');
    } finally {
      setGuardandoEdicion(false);
    }
  }

  return (
    <main>
      <h1>Periodos</h1>
      {error && <p role="alert">{error}</p>}
      <label>
        Mes
        <input
          type="number"
          min="1"
          max="12"
          value={mes}
          onChange={(e) => setMes(Number(e.target.value))}
        />
      </label>
      <label>
        Año
        <input type="number" value={anio} onChange={(e) => setAnio(Number(e.target.value))} />
      </label>
      <button onClick={cargarDatos} disabled={cargando}>
        {cargando ? 'Cargando…' : 'Cargar periodo'}
      </button>

      <table>
        <thead>
          <tr>
            <th>Empleado</th>
            <th>Cuota (h)</th>
            <th>Total</th>
            <th>Días incompletos</th>
          </tr>
        </thead>
        <tbody>
          {empleados.map((empleado) => {
            const resumen = resumenes.find((r) => r.employee_id === empleado.id);
            const cierre = resultadosCierre?.find((r) => r.employeeId === empleado.id);
            return (
              <tr key={empleado.id}>
                <td>{empleado.nombre}</td>
                <td>{resumen?.cuota_horas ?? '—'}</td>
                <td>{resumen ? resumen.valor_pesos.total : '—'}</td>
                <td>
                  {cierre && cierre.diasIncompletos.length > 0
                    ? `${cierre.diasIncompletos.length}: ${cierre.diasIncompletos.join(', ')}`
                    : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <button onClick={cerrarPeriodoActual} disabled={cerrando || empleados.length === 0}>
        {cerrando ? 'Cerrando…' : 'Cerrar periodo'}
      </button>

      <h2>Corregir un fichaje</h2>
      <form onSubmit={guardarEdicion}>
        <label>
          Empleado
          <select
            value={empleadoIdEdicion}
            onChange={(e) => setEmpleadoIdEdicion(e.target.value)}
            required
          >
            <option value="">Elegir…</option>
            {empleados.map((empleado) => (
              <option key={empleado.id} value={empleado.id}>
                {empleado.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Fecha
          <input
            type="date"
            value={fechaEdicion}
            onChange={(e) => setFechaEdicion(e.target.value)}
            required
          />
        </label>
        <label>
          Ingreso
          <input
            type="datetime-local"
            value={ingresoEdicion}
            onChange={(e) => setIngresoEdicion(e.target.value)}
          />
        </label>
        <label>
          Salida a almuerzo
          <input
            type="datetime-local"
            value={salidaAlmuerzoEdicion}
            onChange={(e) => setSalidaAlmuerzoEdicion(e.target.value)}
          />
        </label>
        <label>
          Regreso de almuerzo
          <input
            type="datetime-local"
            value={regresoAlmuerzoEdicion}
            onChange={(e) => setRegresoAlmuerzoEdicion(e.target.value)}
          />
        </label>
        <label>
          Salida
          <input
            type="datetime-local"
            value={salidaEdicion}
            onChange={(e) => setSalidaEdicion(e.target.value)}
          />
        </label>
        <button type="submit" disabled={guardandoEdicion}>
          {guardandoEdicion ? 'Guardando…' : 'Guardar corrección'}
        </button>
      </form>
    </main>
  );
}
```

**Nota sobre la zona horaria:** `<input type="datetime-local">` no incluye offset — se le agrega `-05:00` (Colombia) al enviar, para que el motor interprete la hora correctamente. Sin esto, el servidor interpretaría la hora en su propia zona (probablemente UTC), corriendo cada marca 5 horas — un error real de nómina, no cosmético.

- [ ] **Step 2: Enlazar la organización a su página de periodos**

En `apps/web/app/dashboard/page.tsx`, el `<li>` que lista cada membresía hoy dice:

```tsx
<li key={m.org_id}>
  {m.organizations?.nombre} — {m.rol}{' '}
  <a href={`/dashboard/empleados/${m.org_id}`}>Ver empleados</a>
</li>
```

Cambiarlo para agregar el enlace a periodos:

```tsx
<li key={m.org_id}>
  {m.organizations?.nombre} — {m.rol}{' '}
  <a href={`/dashboard/empleados/${m.org_id}`}>Ver empleados</a>{' '}
  <a href={`/dashboard/periodos/${m.org_id}`}>Ver periodos</a>
</li>
```

- [ ] **Step 3: Verificar que las pruebas existentes siguen pasando y que compila**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — mismas pruebas de antes

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso, con `/dashboard/periodos/[orgId]` listada

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/dashboard/periodos apps/web/app/dashboard/page.tsx
git commit -m "feat(web): página de periodos — resumen liquidado y corrección de fichajes"
```

---

## Task 8: Verificación manual end-to-end

**Files:**
- Ninguno nuevo — esta tarea es enteramente de verificación.

**Interfaces:**
- Consumes: todo lo de las Tasks 1-7.
- Produces: confirmación de que el esqueleto caminante completo funciona de punta a punta, con datos reales.

- [ ] **Step 1: Recorrido completo**

Invocar la skill `run` para arrancar `apps/web`. Con el empleado real ya aceptado (`juanfe.gutierrez+aceptar@gmail.com`, del plan anterior) y su organización:

1. Como owner: si la organización de ese empleado no tiene `work_policies` (fue creada antes de este plan), crear una organización nueva de prueba con el asistente ampliado, o insertar la política a mano para la existente — decidir según lo que exista en ese momento.
2. Iniciar sesión como el empleado real, ir a `/bienvenida`, marcar los 4 botones en orden (ingreso, salida almuerzo, regreso, salida) — confirmar que cada uno se habilita/deshabilita correctamente y que las horas quedan guardadas.
3. Como owner, ir a `/dashboard/periodos/<orgId>`, cargar el mes actual, confirmar que aparece el empleado.
4. Corregir a propósito un dato (por ejemplo la hora de salida) usando el formulario de corrección, confirmar que se guarda.
5. Hacer clic en "Cerrar periodo" — confirmar que aparece el resumen con horas y valor total, y que no hay errores en la consola del navegador.
6. Volver a cargar el periodo (recargar la página, "Cargar periodo" de nuevo) — confirmar que el resumen persiste.
7. Revisar en Supabase (tabla `audit_log`) que la corrección del paso 4 quedó registrada con `antes`/`despues`.

- [ ] **Step 2: Reportar el resultado**

Confirmar explícitamente cada punto del Step 1 antes de dar la tarea por completa.

---

## Al terminar

Con esto, el esqueleto caminante original queda completo de punta a punta: crear organización → invitar empleado → el empleado acepta y ficha → el administrador ve el resumen liquidado y lo corrige cuando hace falta. Fuera de este plan quedan, para planes futuros: el ciclo de aprobación (borrador→enviado→aprobado), los resúmenes automáticos con IA y las notificaciones por correo/Telegram, leer `labor_rates` de la base en vez del paquete, editar una `work_policy` existente, y la app Android.
