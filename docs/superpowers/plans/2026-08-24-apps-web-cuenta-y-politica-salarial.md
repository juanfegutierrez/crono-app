# Cuenta y política salarial — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cerrar tres huecos funcionales básicos de `apps/web`: cerrar sesión, recuperar una contraseña olvidada, y que el owner/admin pueda editar el salario/días laborales de su organización después de crearla, con historial versionado.

**Architecture:** Reutiliza exactamente los patrones ya establecidos en el proyecto — el flujo de hash-fragment de `/aceptar-invitacion` para recuperar contraseña, el patrón de página-por-organización (`/dashboard/periodos/[orgId]`) para la página de configuración, y el patrón de versionado por `vigente_desde`/`vigente_hasta` que ya usa `work_policies` (una fila por vigencia, nunca se sobrescribe). Antes de las tres piezas nuevas, se extrae a un módulo compartido la lógica de fecha/hora de Colombia que hoy está duplicada en 6 archivos — un hallazgo de la revisión final del plan anterior, y este plan necesita esa misma lógica en un séptimo sitio (la nueva ruta de política salarial).

**Tech Stack:** Next.js (App Router) + Supabase (`@supabase/ssr`, `@supabase/supabase-js`), TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-24-apps-web-cuenta-y-politica-salarial-design.md`

## Global Constraints

- Nunca usar `service_role` en ninguna ruta nueva — todas usan `crearClienteServidor()`.
- Nunca confiar en el reloj/URL del cliente para nada de lo que dependa la seguridad o la nómina — la fecha de Colombia y la decisión de "está cerrado este periodo" se calculan siempre en el servidor.
- Los errores de Supabase se registran con `console.error` en el servidor; al cliente solo llega un mensaje genérico y el mismo código de estado que ya usa el resto de rutas del proyecto.
- El enlace de recuperación de contraseña de Supabase llega con la sesión en el fragmento de la URL (`#access_token=...`), nunca como query param — la página que lo recibe debe parsear el fragmento en el cliente y llamar `setSession` a mano, igual que `/aceptar-invitacion` (el cliente de este proyecto usa `@supabase/ssr` con `flowType: 'pkce'` fijo, que rechaza la detección automática de un fragmento implícito).
- `work_policies` nunca se sobrescribe — un cambio de política cierra la vigente (`vigente_hasta`) e inserta una fila nueva (`vigente_desde` = hoy, fecha Colombia).
- La API de este proyecto usa `?orgId=...` (query param) o `orgId` en el body — nunca `[orgId]` como segmento de ruta en una API route (sí se usa como segmento de ruta en páginas, ej. `/dashboard/periodos/[orgId]`).

---

### Task 1: Extraer `lib/colombia-fecha.ts` y consolidar los 6 sitios duplicados

**Files:**
- Create: `apps/web/lib/colombia-fecha.ts`
- Test: `apps/web/test/colombia-fecha.test.ts`
- Modify: `apps/web/app/api/time-entries/marcar/route.ts`
- Modify: `apps/web/app/api/time-entries/route.ts`
- Modify: `apps/web/app/api/organizations/route.ts`
- Modify: `apps/web/app/bienvenida/page.tsx`
- Modify: `apps/web/app/dashboard/periodos/[orgId]/page.tsx`
- Modify: `apps/web/lib/periods/cerrarPeriodo.ts`
- Modify: `apps/web/test/organizations-policy.test.ts`

**Interfaces:**
- Produces (usado por las Tasks 2-6 y por los 6 sitios reescritos en esta misma Task):
  - `OFFSET_COLOMBIA_MINUTOS: number` (= `-300`)
  - `aInstanteColombia(instante: Date | string | number): Date` — desplaza un instante UTC por el offset de Colombia; leer los campos UTC del resultado da la hora/fecha de pared en Colombia.
  - `fechaHoyColombia(ahora?: Date): string` — `"YYYY-MM-DD"`, usa `new Date()` si no se pasa argumento.
  - `horaColombia(isoString: string | null | undefined): string` — `"HH:mm"`, o `'—'` si no hay valor.
  - `isoADatetimeLocal(isoString: string | null): string` — `"YYYY-MM-DDTHH:mm"`, o `''` si no hay valor.
  - `fechaColombiaDe(isoString: string): string | null` — `"YYYY-MM-DD"`, o `null` si el string no es una fecha válida.
  - `primerYUltimoDia(mes: number, anio: number): { desde: string; hasta: string }`

Este es un refactor de comportamiento idéntico — ningún sitio cambia lo que hace, solo de dónde importa la lógica. La Task termina cuando las pruebas existentes de los 6 archivos modificados (y las nuevas del módulo) pasan sin cambios de comportamiento.

- [ ] **Step 1: Escribir las pruebas del módulo nuevo**

```typescript
// apps/web/test/colombia-fecha.test.ts
import { describe, it, expect } from 'vitest';
import {
  OFFSET_COLOMBIA_MINUTOS,
  aInstanteColombia,
  fechaHoyColombia,
  horaColombia,
  isoADatetimeLocal,
  fechaColombiaDe,
  primerYUltimoDia,
} from '../lib/colombia-fecha';

describe('OFFSET_COLOMBIA_MINUTOS', () => {
  it('es -300 (Colombia está 5 horas detrás de UTC, sin horario de verano)', () => {
    expect(OFFSET_COLOMBIA_MINUTOS).toBe(-300);
  });
});

describe('aInstanteColombia', () => {
  it('resta 5 horas a un instante UTC', () => {
    const resultado = aInstanteColombia('2026-08-24T15:06:19.000Z');
    expect(resultado.toISOString()).toBe('2026-08-24T10:06:19.000Z');
  });

  it('cruza al día anterior cuando la hora UTC cae de madrugada', () => {
    const resultado = aInstanteColombia('2026-08-24T02:00:00.000Z');
    expect(resultado.toISOString()).toBe('2026-08-23T21:00:00.000Z');
  });

  it('acepta un Date además de un string', () => {
    const resultado = aInstanteColombia(new Date('2026-08-24T15:06:19.000Z'));
    expect(resultado.toISOString()).toBe('2026-08-24T10:06:19.000Z');
  });
});

describe('fechaHoyColombia', () => {
  it('devuelve la fecha en Colombia, no en UTC, cerca de medianoche UTC', () => {
    const ahora = new Date('2026-09-01T02:00:00.000Z'); // 31 ago 2026, 21:00 Colombia
    expect(fechaHoyColombia(ahora)).toBe('2026-08-31');
  });

  it('usa la hora actual si no se pasa argumento', () => {
    expect(fechaHoyColombia()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('horaColombia', () => {
  it('formatea HH:mm en hora de Colombia', () => {
    expect(horaColombia('2026-08-24T15:06:19.000Z')).toBe('10:06');
  });

  it('devuelve — si no hay valor', () => {
    expect(horaColombia(null)).toBe('—');
    expect(horaColombia(undefined)).toBe('—');
  });
});

describe('isoADatetimeLocal', () => {
  it('formatea YYYY-MM-DDTHH:mm en hora de Colombia', () => {
    expect(isoADatetimeLocal('2026-08-24T15:06:19.000Z')).toBe('2026-08-24T10:06');
  });

  it('devuelve string vacío si no hay valor', () => {
    expect(isoADatetimeLocal(null)).toBe('');
  });
});

describe('fechaColombiaDe', () => {
  it('devuelve la fecha en Colombia de un timestamp', () => {
    expect(fechaColombiaDe('2026-08-24T15:06:19.000Z')).toBe('2026-08-24');
  });

  it('devuelve null si el string no es una fecha válida', () => {
    expect(fechaColombiaDe('no-es-una-fecha')).toBeNull();
  });
});

describe('primerYUltimoDia', () => {
  it('calcula el primer y último día de un mes normal', () => {
    expect(primerYUltimoDia(8, 2026)).toEqual({ desde: '2026-08-01', hasta: '2026-08-31' });
  });

  it('calcula correctamente febrero en año bisiesto', () => {
    expect(primerYUltimoDia(2, 2028)).toEqual({ desde: '2028-02-01', hasta: '2028-02-29' });
  });
});
```

- [ ] **Step 2: Correr las pruebas y confirmar que fallan porque el módulo no existe**

Run: `pnpm --filter @crono/web exec vitest run test/colombia-fecha.test.ts`
Expected: FAIL — `Cannot find module '../lib/colombia-fecha'`

- [ ] **Step 3: Crear el módulo**

```typescript
// apps/web/lib/colombia-fecha.ts

export const OFFSET_COLOMBIA_MINUTOS = -300;

/**
 * Desplaza un instante UTC por el offset de Colombia (-5h, sin horario de
 * verano). Leer los campos UTC del resultado da la hora/fecha de pared en
 * Colombia — el mismo truco en todos los sitios de este proyecto que
 * necesitan "qué hora/día es en Colombia ahora mismo", porque
 * Postgres/PostgREST siempre normaliza timestamptz a UTC al leerlo de
 * vuelta (ver hallazgo de la revisión final de fichaje-cierre-periodo).
 */
export function aInstanteColombia(instante: Date | string | number): Date {
  const ms = instante instanceof Date ? instante.getTime() : new Date(instante).getTime();
  return new Date(ms + OFFSET_COLOMBIA_MINUTOS * 60000);
}

/** "YYYY-MM-DD" en fecha de Colombia. */
export function fechaHoyColombia(ahora: Date = new Date()): string {
  return aInstanteColombia(ahora).toISOString().slice(0, 10);
}

/** "HH:mm" en hora de Colombia, o '—' si no hay valor — para mostrarle al usuario una hora ya marcada. */
export function horaColombia(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  return aInstanteColombia(isoString).toISOString().slice(11, 16);
}

/** "YYYY-MM-DDTHH:mm" en hora de Colombia — para prellenar un <input type="datetime-local">. */
export function isoADatetimeLocal(isoString: string | null): string {
  if (!isoString) return '';
  return aInstanteColombia(isoString).toISOString().slice(0, 16);
}

/**
 * "YYYY-MM-DD" en fecha de Colombia de un timestamp, o null si el string no
 * es una fecha válida (para que el llamador pueda convertir eso en un 400 en
 * vez de dejar que se lance un RangeError sin manejar).
 */
export function fechaColombiaDe(isoString: string): string | null {
  const ms = new Date(isoString).getTime();
  if (!Number.isFinite(ms)) return null;
  return aInstanteColombia(ms).toISOString().slice(0, 10);
}

/** Primer y último día de un mes calendario, como "YYYY-MM-DD". */
export function primerYUltimoDia(mes: number, anio: number): { desde: string; hasta: string } {
  const desde = `${anio}-${String(mes).padStart(2, '0')}-01`;
  const diasEnMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const hasta = `${anio}-${String(mes).padStart(2, '0')}-${String(diasEnMes).padStart(2, '0')}`;
  return { desde, hasta };
}
```

- [ ] **Step 4: Correr las pruebas y confirmar que pasan**

Run: `pnpm --filter @crono/web exec vitest run test/colombia-fecha.test.ts`
Expected: PASS — 14 tests.

- [ ] **Step 5: Reescribir `marcar/route.ts` para usar el módulo**

En `apps/web/app/api/time-entries/marcar/route.ts`, quitar:

```typescript
const OFFSET_COLOMBIA_MINUTOS = -300;
...
function fechaHoyColombia(ahora: Date): string {
  // El "día" del empleado es el día en Colombia, no el día en UTC — a las
  // 11pm en Bogotá todavía faltan 5 horas para que cambie el día en UTC.
  const local = new Date(ahora.getTime() + OFFSET_COLOMBIA_MINUTOS * 60000);
  return local.toISOString().slice(0, 10);
}
```

y agregar, junto a los demás imports:

```typescript
import { fechaHoyColombia } from '@/lib/colombia-fecha';
```

El resto del archivo no cambia — la llamada `fechaHoyColombia(ahora)` ya tenía esa misma firma.

- [ ] **Step 6: Reescribir `time-entries/route.ts` para usar el módulo**

En `apps/web/app/api/time-entries/route.ts`, quitar:

```typescript
const OFFSET_COLOMBIA_MINUTOS = -300;

function fechaColombiaDe(isoString: string): string | null {
  const instante = new Date(isoString).getTime();
  if (!Number.isFinite(instante)) return null;
  return new Date(instante + OFFSET_COLOMBIA_MINUTOS * 60000).toISOString().slice(0, 10);
}
```

y agregar:

```typescript
import { fechaColombiaDe } from '@/lib/colombia-fecha';
```

El resto del archivo no cambia.

- [ ] **Step 7: Reescribir `organizations/route.ts` para usar el módulo**

En `apps/web/app/api/organizations/route.ts`, quitar:

```typescript
const OFFSET_COLOMBIA_MINUTOS = -300;

function fechaHoyColombia(ahora: Date): Date {
  return new Date(ahora.getTime() + OFFSET_COLOMBIA_MINUTOS * 60000);
}
```

agregar:

```typescript
import { aInstanteColombia } from '@/lib/colombia-fecha';
```

y cambiar la única línea que usaba la función local:

```typescript
// Antes:
const hoyColombia = fechaHoyColombia(new Date());
// Ahora:
const hoyColombia = aInstanteColombia(new Date());
```

El resto del archivo no cambia (`hoyColombia` sigue siendo un `Date`, la firma no cambió de tipo).

- [ ] **Step 8: Reescribir `bienvenida/page.tsx` para usar el módulo**

En `apps/web/app/bienvenida/page.tsx`, quitar:

```typescript
const OFFSET_COLOMBIA_MINUTOS = -300;

function fechaHoyColombia(): string {
  const local = new Date(Date.now() + OFFSET_COLOMBIA_MINUTOS * 60000);
  return local.toISOString().slice(0, 10);
}

function horaColombia(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  const local = new Date(new Date(isoString).getTime() + OFFSET_COLOMBIA_MINUTOS * 60000);
  return local.toISOString().slice(11, 16);
}
```

y agregar, junto a los demás imports:

```typescript
import { fechaHoyColombia, horaColombia } from '@/lib/colombia-fecha';
```

El resto del archivo no cambia.

- [ ] **Step 9: Reescribir `dashboard/periodos/[orgId]/page.tsx` para usar el módulo**

En `apps/web/app/dashboard/periodos/[orgId]/page.tsx`, quitar:

```typescript
const OFFSET_COLOMBIA_MINUTOS = -300;

function isoADatetimeLocal(isoString: string | null): string {
  if (!isoString) return '';
  // Postgres/PostgREST devuelve el timestamptz en UTC (+00:00), no en hora de
  // Colombia — hay que restar las 5 horas antes de extraer YYYY-MM-DDTHH:mm,
  // igual que fechaHoyColombia() en marcar/route.ts.
  const local = new Date(new Date(isoString).getTime() + OFFSET_COLOMBIA_MINUTOS * 60000);
  return local.toISOString().slice(0, 16);
}
```

y agregar, junto a los demás imports:

```typescript
import { isoADatetimeLocal } from '@/lib/colombia-fecha';
```

`conOffsetColombia` se queda tal cual (no está duplicada en otro archivo). El resto del archivo no cambia.

- [ ] **Step 10: Reescribir `cerrarPeriodo.ts` para usar el módulo**

En `apps/web/lib/periods/cerrarPeriodo.ts`, quitar:

```typescript
const OFFSET_COLOMBIA_MINUTOS = -300;
...
function primerYUltimoDia(mes: number, anio: number): { desde: string; hasta: string } {
  const desde = `${anio}-${String(mes).padStart(2, '0')}-01`;
  const diasEnMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const hasta = `${anio}-${String(mes).padStart(2, '0')}-${String(diasEnMes).padStart(2, '0')}`;
  return { desde, hasta };
}
```

y agregar:

```typescript
import { OFFSET_COLOMBIA_MINUTOS, primerYUltimoDia } from '@/lib/colombia-fecha';
```

El resto del archivo no cambia (`primerYUltimoDia` y `OFFSET_COLOMBIA_MINUTOS` se siguen usando exactamente igual).

- [ ] **Step 11: Arreglar el cálculo latente de `organizations-policy.test.ts`**

Este test calcula su valor esperado con la fecha UTC en vez de la de Colombia — funciona casi siempre, pero diverge en la ventana de las 7pm a medianoche en Bogotá si el mes cambia justo ahí (hallazgo Minor de la revisión final del plan anterior, no corregido en su momento). Ya que este archivo se toca en esta Task, se arregla ahora.

En `apps/web/test/organizations-policy.test.ts`, cambiar:

```typescript
// Antes:
import { cuotaMensual } from '@crono/domain';
...
const hoy = new Date();
const cuotaEsperada = cuotaMensual(hoy.getUTCMonth() + 1, hoy.getUTCFullYear());
```

por:

```typescript
// Ahora:
import { cuotaMensual } from '@crono/domain';
import { fechaHoyColombia } from '../lib/colombia-fecha';
...
const hoyColombia = new Date(fechaHoyColombia());
const cuotaEsperada = cuotaMensual(hoyColombia.getUTCMonth() + 1, hoyColombia.getUTCFullYear());
```

(`fechaHoyColombia()` da `"YYYY-MM-DD"`; `new Date("YYYY-MM-DD")` lo interpreta como medianoche UTC de esa fecha, así que `getUTCMonth()`/`getUTCFullYear()` devuelven el mes/año de Colombia sin necesitar otro desplazamiento.)

- [ ] **Step 12: Correr todas las pruebas afectadas y confirmar que pasan sin cambios de comportamiento**

Run: `pnpm --filter @crono/web run test`
Expected: PASS — mismos 28 tests que antes de esta Task (más los 14 nuevos de `colombia-fecha.test.ts` = 42), ninguno cambia de expectativa.

Run: `pnpm -r typecheck`
Expected: PASS.

- [ ] **Step 13: Commit**

```bash
git add apps/web/lib/colombia-fecha.ts apps/web/test/colombia-fecha.test.ts apps/web/app/api/time-entries/marcar/route.ts apps/web/app/api/time-entries/route.ts apps/web/app/api/organizations/route.ts apps/web/app/bienvenida/page.tsx "apps/web/app/dashboard/periodos/[orgId]/page.tsx" apps/web/lib/periods/cerrarPeriodo.ts apps/web/test/organizations-policy.test.ts
git commit -m "refactor(web): extrae lib/colombia-fecha.ts y consolida 6 sitios duplicados"
```

---

### Task 2: Cerrar sesión

**Files:**
- Modify: `apps/web/app/dashboard/page.tsx`
- Modify: `apps/web/app/bienvenida/page.tsx`

**Interfaces:**
- Consumes: `crearClienteNavegador()` de `apps/web/lib/supabase/client.ts` (ya existe, usado en `/login` y `/aceptar-invitacion`).
- No produce nada que otra Task consuma.

Sin prueba automatizada — es un botón y una llamada a `supabase.auth.signOut()`, mismo criterio que ya aplican los botones de fichaje de `/bienvenida` ("no tiene prueba automatizada; capa de presentación"). Se verifica a mano en la Task 6.

- [ ] **Step 1: Agregar el botón a `/dashboard`**

En `apps/web/app/dashboard/page.tsx`, agregar el import:

```typescript
import { crearClienteNavegador } from '@/lib/supabase/client';
```

Agregar la función, dentro del componente, junto a las demás funciones:

```typescript
  async function cerrarSesion() {
    const cliente = crearClienteNavegador();
    await cliente.auth.signOut();
    router.push('/login');
    router.refresh();
  }
```

Y el botón en el JSX, justo después de `<h1>Mis organizaciones</h1>`:

```tsx
      <h1>Mis organizaciones</h1>
      <button onClick={cerrarSesion}>Cerrar sesión</button>
```

- [ ] **Step 2: Agregar el botón a `/bienvenida`**

En `apps/web/app/bienvenida/page.tsx`, agregar el import:

```typescript
import { crearClienteNavegador } from '@/lib/supabase/client';
```

Agregar la función, dentro del componente:

```typescript
  async function cerrarSesion() {
    const cliente = crearClienteNavegador();
    await cliente.auth.signOut();
    router.push('/login');
    router.refresh();
  }
```

Y el botón en el JSX, justo después de `<h1>¡Listo!</h1>`:

```tsx
      <h1>¡Listo!</h1>
      <button onClick={cerrarSesion}>Cerrar sesión</button>
```

- [ ] **Step 3: Verificar que compila**

Run: `pnpm --filter @crono/web exec tsc --noEmit`
Expected: sin errores.

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/dashboard/page.tsx apps/web/app/bienvenida/page.tsx
git commit -m "feat(web): botón de cerrar sesión en /dashboard y /bienvenida"
```

---

### Task 3: Recuperar contraseña

**Files:**
- Modify: `apps/web/app/login/page.tsx`
- Create: `apps/web/app/olvide-contrasena/page.tsx`
- Create: `apps/web/app/restablecer-contrasena/page.tsx`

**Interfaces:**
- Consumes: `crearClienteNavegador()` (igual que Task 2 y que `/aceptar-invitacion`).
- No produce nada que otra Task consuma.

Sin prueba automatizada realista para el flujo completo — el enlace real de Supabase no se puede generar limpiamente en un test unitario, mismo motivo que ya aplicó a `/aceptar-invitacion`. Se verifica a mano con un correo real en la Task 6, siguiendo la misma disciplina que encontró el bug de PKCE/hash-fragment la vez pasada.

- [ ] **Step 1: Agregar el enlace en `/login`**

En `apps/web/app/login/page.tsx`, agregar el enlace justo después del `</form>`:

```tsx
      </form>
      {error && <p role="alert">{error}</p>}
      <p>
        <a href="/olvide-contrasena">¿Olvidaste tu contraseña?</a>
      </p>
```

(el bloque `{error && <p role="alert">{error}</p>}` ya existe justo debajo del `</form>` — el enlace nuevo va después de esa línea, no la reemplaza.)

- [ ] **Step 2: Crear `/olvide-contrasena`**

```tsx
// apps/web/app/olvide-contrasena/page.tsx
'use client';

import { useState } from 'react';
import { crearClienteNavegador } from '@/lib/supabase/client';

export default function OlvideContrasenaPage() {
  const [email, setEmail] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function pedirEnlace(evento: React.FormEvent) {
    evento.preventDefault();
    setEnviando(true);
    try {
      const cliente = crearClienteNavegador();
      const { error } = await cliente.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/restablecer-contrasena`,
      });
      // Nunca se revela si el correo existe o no — mismo mensaje siempre,
      // para no dejar enumerar cuentas reales a través de este formulario.
      if (error) {
        console.error('Error solicitando el enlace de recuperación:', error);
      }
      setEnviado(true);
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <main>
        <h1>Revisa tu correo</h1>
        <p>Si {email} tiene una cuenta, te llegará un enlace para poner una contraseña nueva.</p>
      </main>
    );
  }

  return (
    <main>
      <h1>¿Olvidaste tu contraseña?</h1>
      <form onSubmit={pedirEnlace}>
        <label>
          Correo
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <button type="submit" disabled={enviando}>
          {enviando ? 'Enviando…' : 'Enviar enlace'}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 3: Crear `/restablecer-contrasena`**

```tsx
// apps/web/app/restablecer-contrasena/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { crearClienteNavegador } from '@/lib/supabase/client';

export default function RestablecerContrasenaPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enlaceInvalido, setEnlaceInvalido] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    async function abrirSesionDesdeElFragmento() {
      // Mismo mecanismo que /aceptar-invitacion: el enlace de recuperación
      // de Supabase también llega con la sesión en el fragmento de la URL
      // (#access_token=…), nunca en un query param que el servidor pueda
      // leer, y el cliente está fijado en flujo PKCE, así que la detección
      // automática de @supabase/ssr no sirve aquí — hay que leerlo a mano.
      const fragmento = new URLSearchParams(window.location.hash.slice(1));

      const descripcionDeError = fragmento.get('error_description');
      const hayError = Boolean(
        fragmento.get('error') || fragmento.get('error_code') || descripcionDeError
      );
      if (hayError) {
        setEnlaceInvalido(true);
        setError(
          descripcionDeError ??
            'Este enlace ya no es válido. Pide uno nuevo desde "¿Olvidaste tu contraseña?".'
        );
        return;
      }

      const cliente = crearClienteNavegador();

      const accessToken = fragmento.get('access_token');
      const refreshToken = fragmento.get('refresh_token');
      if (accessToken && refreshToken) {
        const { error: sesionError } = await cliente.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (sesionError) {
          setEnlaceInvalido(true);
          setError(sesionError.message);
          return;
        }
        window.history.replaceState(window.history.state, '', window.location.pathname);
      }

      const {
        data: { user },
      } = await cliente.auth.getUser();
      if (!user) {
        router.push('/login');
      }
    }
    abrirSesionDesdeElFragmento();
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
      router.push('/dashboard');
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  if (enlaceInvalido) {
    return (
      <main>
        <h1>Enlace no válido</h1>
        <p role="alert">{error}</p>
        <p>
          <a href="/olvide-contrasena">Pide un enlace nuevo</a>.
        </p>
      </main>
    );
  }

  return (
    <main>
      <h1>Pon tu nueva contraseña</h1>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={ponerContrasena}>
        <label>
          Contraseña nueva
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
          {enviando ? 'Guardando…' : 'Guardar'}
        </button>
      </form>
    </main>
  );
}
```

Nota: tras poner la contraseña, redirige a `/dashboard` (no a `/bienvenida` como `/aceptar-invitacion`) porque este flujo lo usan tanto empleados como owners/admins — `/dashboard` ya se redirige solo a `/bienvenida` para quien no sea gestor (ver `cargarMe()` en `dashboard/page.tsx`).

- [ ] **Step 4: Verificar que compila**

Run: `pnpm --filter @crono/web exec tsc --noEmit`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/login/page.tsx apps/web/app/olvide-contrasena/page.tsx apps/web/app/restablecer-contrasena/page.tsx
git commit -m "feat(web): flujo de recuperar contraseña (/olvide-contrasena, /restablecer-contrasena)"
```

---

### Task 4: `GET`/`PUT /api/organizations/work-policy`

**Files:**
- Create: `apps/web/app/api/organizations/work-policy/route.ts`
- Test: `apps/web/test/work-policy.test.ts`

**Interfaces:**
- Consumes: `aInstanteColombia`, `fechaHoyColombia` de `apps/web/lib/colombia-fecha.ts` (Task 1); `cuotaMensual` de `@crono/domain` (ya existe, mismo uso que `organizations/route.ts`).
- Produces (usado por la Task 5):
  - `GET /api/organizations/work-policy?orgId=...` → `{ politica: { vigente_desde, dias_semana, descuento_almuerzo, valor_hora_ordinaria } | null }`
  - `PUT /api/organizations/work-policy` con body `{ orgId, salarioMensual, diasSemana, descuentoAlmuerzo }` → la política nueva, mismas 4 columnas que el `GET`.

- [ ] **Step 1: Escribir las pruebas**

```typescript
// apps/web/test/work-policy.test.ts
import { describe, it, expect, vi } from 'vitest';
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

const { GET, PUT } = await import('../app/api/organizations/work-policy/route');
const { POST: crearOrganizacion } = await import('../app/api/organizations/route');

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

function peticionGet(orgId: string): Request {
  return new Request(`http://localhost/api/organizations/work-policy?orgId=${orgId}`);
}

function peticionPut(body: unknown): Request {
  return new Request('http://localhost/api/organizations/work-policy', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function crearOrgDePrueba(nombre: string): Promise<string> {
  const respuesta = await crearOrganizacion(
    new Request('http://localhost/api/organizations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        nombre,
        salarioMensual: 1300000,
        diasSemana: 6,
        descuentoAlmuerzo: true,
      }),
    })
  );
  const { id } = await respuesta.json();
  return id;
}

describe('GET/PUT /api/organizations/work-policy', () => {
  it('un owner cierra la política vigente e inserta una nueva', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa con política editable');

      const respuestaGetAntes = await GET(peticionGet(orgId));
      const { politica: politicaAntes } = await respuestaGetAntes.json();
      expect(politicaAntes.dias_semana).toBe(6);

      const respuestaPut = await PUT(
        peticionPut({ orgId, salarioMensual: 2000000, diasSemana: 5, descuentoAlmuerzo: false })
      );
      expect(respuestaPut.status).toBe(200);
      const nuevaPolitica = await respuestaPut.json();
      expect(nuevaPolitica.dias_semana).toBe(5);
      expect(nuevaPolitica.descuento_almuerzo).toBe(false);

      const servicio = clienteDeServicio();
      const { data: filas } = await servicio
        .from('work_policies')
        .select('vigente_desde, vigente_hasta, dias_semana')
        .eq('org_id', orgId)
        .order('vigente_desde');
      expect(filas).toHaveLength(2);
      expect(filas![0].vigente_hasta).not.toBeNull();
      expect(filas![0].dias_semana).toBe(6);
      expect(filas![1].vigente_hasta).toBeNull();
      expect(filas![1].dias_semana).toBe(5);

      const respuestaGetDespues = await GET(peticionGet(orgId));
      const { politica: politicaDespues } = await respuestaGetDespues.json();
      expect(politicaDespues.dias_semana).toBe(5);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('editar dos veces el mismo día no deja un rango de fechas invertido', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa con doble edición');

      await PUT(peticionPut({ orgId, salarioMensual: 1500000, diasSemana: 6, descuentoAlmuerzo: true }));
      await PUT(peticionPut({ orgId, salarioMensual: 1600000, diasSemana: 6, descuentoAlmuerzo: true }));

      const servicio = clienteDeServicio();
      const { data: filas } = await servicio
        .from('work_policies')
        .select('vigente_desde, vigente_hasta')
        .eq('org_id', orgId)
        .order('vigente_desde')
        .order('vigente_hasta', { nullsFirst: false });
      expect(filas).toHaveLength(3);
      for (const fila of filas!) {
        if (fila.vigente_hasta) {
          expect(fila.vigente_hasta >= fila.vigente_desde).toBe(true);
        }
      }
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('un empleado recibe 403 al intentar editar', async () => {
    let owner: UsuarioDePrueba | undefined;
    let empleado: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa para probar 403');

      empleado = await crearUsuarioDePrueba();
      const servicio = clienteDeServicio();
      const { data: empleadoFila } = await servicio
        .from('employees')
        .insert({ org_id: orgId, nombre: 'Empleado de prueba', activo: true })
        .select('id')
        .single();
      await servicio
        .from('memberships')
        .insert({ user_id: empleado.id, org_id: orgId, rol: 'empleado', employee_id: empleadoFila!.id });

      await iniciarSesionEnCookieJar(empleado.email, empleado.password);
      const respuesta = await PUT(
        peticionPut({ orgId, salarioMensual: 2000000, diasSemana: 5, descuentoAlmuerzo: false })
      );
      expect(respuesta.status).toBe(403);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (empleado) await borrarUsuarioDePrueba(empleado.id);
    }
  });

  it('rechaza el cambio si el periodo del mes actual ya está cerrado', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa con periodo cerrado');

      const { fechaHoyColombia } = await import('../lib/colombia-fecha');
      const [anioHoy, mesHoy] = fechaHoyColombia().split('-').map(Number);
      const servicio = clienteDeServicio();
      await servicio.from('periods').insert({ org_id: orgId, mes: mesHoy, anio: anioHoy, estado: 'cerrado' });

      const respuesta = await PUT(
        peticionPut({ orgId, salarioMensual: 2000000, diasSemana: 5, descuentoAlmuerzo: false })
      );
      expect(respuesta.status).toBe(400);

      const { data: filas } = await servicio.from('work_policies').select('id').eq('org_id', orgId);
      expect(filas).toHaveLength(1);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });
});
```

- [ ] **Step 2: Correr las pruebas y confirmar que fallan porque la ruta no existe**

Run: `pnpm --filter @crono/web exec vitest run test/work-policy.test.ts`
Expected: FAIL — `Cannot find module '../app/api/organizations/work-policy/route'`

- [ ] **Step 3: Implementar la ruta**

```typescript
// apps/web/app/api/organizations/work-policy/route.ts
import { NextResponse } from 'next/server';
import { cuotaMensual } from '@crono/domain';
import { crearClienteServidor } from '@/lib/supabase/server';
import { aInstanteColombia, fechaHoyColombia } from '@/lib/colombia-fecha';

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
    return NextResponse.json({ error: 'orgId es obligatorio' }, { status: 400 });
  }

  const { data: politica, error } = await supabase
    .from('work_policies')
    .select('vigente_desde, dias_semana, descuento_almuerzo, valor_hora_ordinaria')
    .eq('org_id', orgId)
    .is('vigente_hasta', null)
    .maybeSingle();
  if (error) {
    console.error('Error consultando la política laboral:', error);
    return NextResponse.json({ error: 'No se pudo consultar la política laboral' }, { status: 400 });
  }

  return NextResponse.json({ politica });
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
  const salarioMensual = typeof body?.salarioMensual === 'number' ? body.salarioMensual : NaN;
  const diasSemana = typeof body?.diasSemana === 'number' ? body.diasSemana : NaN;
  const descuentoAlmuerzo =
    typeof body?.descuentoAlmuerzo === 'boolean' ? body.descuentoAlmuerzo : null;
  if (
    !orgId ||
    !Number.isFinite(salarioMensual) ||
    salarioMensual <= 0 ||
    !Number.isInteger(diasSemana) ||
    diasSemana < 1 ||
    diasSemana > 7 ||
    descuentoAlmuerzo === null
  ) {
    return NextResponse.json(
      { error: 'orgId, salarioMensual, diasSemana y descuentoAlmuerzo son obligatorios' },
      { status: 400 }
    );
  }

  const { data: membresia, error: membresiaError } = await supabase
    .from('memberships')
    .select('rol')
    .eq('user_id', user.id)
    .eq('org_id', orgId)
    .maybeSingle();
  if (membresiaError) {
    console.error('Error consultando la membresía del solicitante:', membresiaError);
  }
  if (!membresia || !['owner', 'admin'].includes(membresia.rol)) {
    return NextResponse.json(
      { error: 'No tienes permiso para editar la política de esta organización' },
      { status: 403 }
    );
  }

  // La tarifa se calcula y valida ANTES de tocar nada, mismo criterio que
  // POST /api/organizations tras el hallazgo Critical de la revisión final
  // del plan anterior (una tarifa inválida no debe dejar la política a
  // medio cerrar).
  const hoyColombia = aInstanteColombia(new Date());
  const cuota = cuotaMensual(hoyColombia.getUTCMonth() + 1, hoyColombia.getUTCFullYear());
  const valorHoraOrdinaria = Math.round((salarioMensual / cuota) * 100) / 100;
  const vigenteDesde = hoyColombia.toISOString().slice(0, 10);
  if (valorHoraOrdinaria <= 0) {
    return NextResponse.json(
      { error: 'El salario mensual es demasiado bajo para calcular una tarifa por hora' },
      { status: 400 }
    );
  }

  // El nuevo vigente_desde siempre es hoy, así que el único periodo cerrado
  // que un cambio de política podría corromper (en un futuro recálculo) es
  // el del mes actual — los meses pasados ya cerrados quedan fuera de rango.
  const [anioHoy, mesHoy] = fechaHoyColombia().split('-').map(Number);
  const { data: periodoActual, error: periodoError } = await supabase
    .from('periods')
    .select('estado')
    .eq('org_id', orgId)
    .eq('mes', mesHoy)
    .eq('anio', anioHoy)
    .maybeSingle();
  if (periodoError) {
    console.error('Error consultando el periodo actual:', periodoError);
    return NextResponse.json({ error: 'No se pudo verificar el periodo actual' }, { status: 400 });
  }
  if (periodoActual?.estado === 'cerrado') {
    return NextResponse.json(
      {
        error: `Ya cerraste el periodo de ${mesHoy}/${anioHoy} con la política actual; no puedes cambiar la tarifa desde antes de esa fecha`,
      },
      { status: 400 }
    );
  }

  const { data: politicaVigente, error: vigenteError } = await supabase
    .from('work_policies')
    .select('id, vigente_desde')
    .eq('org_id', orgId)
    .is('vigente_hasta', null)
    .maybeSingle();
  if (vigenteError) {
    console.error('Error consultando la política vigente:', vigenteError);
    return NextResponse.json({ error: 'No se pudo consultar la política vigente' }, { status: 400 });
  }
  if (!politicaVigente) {
    return NextResponse.json(
      { error: 'Esta organización no tiene una política laboral configurada' },
      { status: 400 }
    );
  }

  // Si la política vigente se creó hoy mismo (dos ediciones el mismo día),
  // "ayer" quedaría antes de su propio vigente_desde — un rango invertido.
  // En ese caso se cierra el mismo día en vez de un día antes.
  const ayerColombia = new Date(hoyColombia.getTime() - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const vigenteHastaAnterior =
    ayerColombia < politicaVigente.vigente_desde ? politicaVigente.vigente_desde : ayerColombia;

  const { error: cierreError } = await supabase
    .from('work_policies')
    .update({ vigente_hasta: vigenteHastaAnterior })
    .eq('id', politicaVigente.id);
  if (cierreError) {
    console.error('Error cerrando la política vigente:', cierreError);
    return NextResponse.json({ error: 'No se pudo actualizar la política laboral' }, { status: 400 });
  }

  const { data: nuevaPolitica, error: insertError } = await supabase
    .from('work_policies')
    .insert({
      org_id: orgId,
      vigente_desde: vigenteDesde,
      dias_semana: diasSemana,
      descuento_almuerzo: descuentoAlmuerzo,
      valor_hora_ordinaria: valorHoraOrdinaria,
    })
    .select('vigente_desde, dias_semana, descuento_almuerzo, valor_hora_ordinaria')
    .single();
  if (insertError) {
    console.error('Error insertando la nueva política laboral:', insertError);
    return NextResponse.json(
      { error: 'La tarifa anterior se cerró, pero no se pudo guardar la nueva. Contacta soporte.' },
      { status: 500 }
    );
  }

  return NextResponse.json(nuevaPolitica);
}
```

- [ ] **Step 4: Correr las pruebas y confirmar que pasan**

Run: `pnpm --filter @crono/web exec vitest run test/work-policy.test.ts`
Expected: PASS — 4 tests.

- [ ] **Step 5: Correr toda la suite y typecheck**

Run: `pnpm --filter @crono/web run test`
Expected: PASS.

Run: `pnpm -r typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/app/api/organizations/work-policy/route.ts apps/web/test/work-policy.test.ts
git commit -m "feat(web): GET/PUT /api/organizations/work-policy con historial versionado"
```

---

### Task 5: Página `/dashboard/configuracion/[orgId]`

**Files:**
- Create: `apps/web/app/dashboard/configuracion/[orgId]/page.tsx`
- Modify: `apps/web/app/dashboard/page.tsx`

**Interfaces:**
- Consumes: `GET`/`PUT /api/organizations/work-policy` (Task 4), mismos contratos documentados ahí.

Sin prueba automatizada (capa de presentación) — se verifica a mano en la Task 6.

- [ ] **Step 1: Agregar el enlace en `/dashboard`**

En `apps/web/app/dashboard/page.tsx`, cambiar:

```tsx
            {m.organizations?.nombre} — {m.rol}{' '}
            <a href={`/dashboard/empleados/${m.org_id}`}>Ver empleados</a>{' '}
            <a href={`/dashboard/periodos/${m.org_id}`}>Ver periodos</a>
```

por:

```tsx
            {m.organizations?.nombre} — {m.rol}{' '}
            <a href={`/dashboard/empleados/${m.org_id}`}>Ver empleados</a>{' '}
            <a href={`/dashboard/periodos/${m.org_id}`}>Ver periodos</a>{' '}
            <a href={`/dashboard/configuracion/${m.org_id}`}>Configuración</a>
```

- [ ] **Step 2: Crear la página**

```tsx
// apps/web/app/dashboard/configuracion/[orgId]/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

interface Politica {
  vigente_desde: string;
  dias_semana: number;
  descuento_almuerzo: boolean;
  valor_hora_ordinaria: number;
}

export default function ConfiguracionPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;

  const [politica, setPolitica] = useState<Politica | null>(null);
  const [salarioMensual, setSalarioMensual] = useState('');
  const [diasSemana, setDiasSemana] = useState('6');
  const [descuentoAlmuerzo, setDescuentoAlmuerzo] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function cargarPolitica() {
    const respuesta = await fetch(`/api/organizations/work-policy?orgId=${orgId}`);
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      setError(datos?.error ?? 'No se pudo cargar la política laboral');
      return;
    }
    setPolitica(datos?.politica ?? null);
    if (datos?.politica) {
      setDiasSemana(String(datos.politica.dias_semana));
      setDescuentoAlmuerzo(datos.politica.descuento_almuerzo);
    }
  }

  useEffect(() => {
    cargarPolitica();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  async function guardarPolitica(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    setMensaje(null);
    setGuardando(true);
    try {
      const respuesta = await fetch('/api/organizations/work-policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgId,
          salarioMensual: Number(salarioMensual),
          diasSemana: Number(diasSemana),
          descuentoAlmuerzo,
        }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo guardar la política laboral');
        return;
      }
      setSalarioMensual('');
      setMensaje('Política laboral actualizada.');
      await cargarPolitica();
    } finally {
      setGuardando(false);
    }
  }

  return (
    <main>
      <h1>Configuración</h1>
      {error && <p role="alert">{error}</p>}
      {mensaje && <p>{mensaje}</p>}
      {politica && (
        <section>
          <h2>Política vigente desde {politica.vigente_desde}</h2>
          <p>Valor hora ordinaria: {politica.valor_hora_ordinaria}</p>
          <p>Días laborales por semana: {politica.dias_semana}</p>
          <p>Descuenta hora de almuerzo: {politica.descuento_almuerzo ? 'sí' : 'no'}</p>
        </section>
      )}
      <h2>Cambiar la política</h2>
      <form onSubmit={guardarPolitica}>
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
        <button type="submit" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 3: Verificar que compila y que el build de Next pasa**

Run: `pnpm --filter @crono/web exec tsc --noEmit`
Expected: sin errores.

Run: `pnpm --filter @crono/web run build`
Expected: build exitoso, incluye la ruta `/dashboard/configuracion/[orgId]` en el listado de páginas.

- [ ] **Step 4: Commit**

```bash
git add "apps/web/app/dashboard/configuracion/[orgId]/page.tsx" apps/web/app/dashboard/page.tsx
git commit -m "feat(web): página /dashboard/configuracion/[orgId] para editar la política salarial"
```

---

### Task 6: Verificación manual end-to-end

**Files:**
- Ninguno nuevo — esta tarea es enteramente de verificación.

**Interfaces:**
- Consumes: todo lo de las Tasks 1-5.
- Produces: confirmación de que los tres flujos funcionan de punta a punta, con datos reales.

- [ ] **Step 1: Recorrido completo**

Invocar la skill `run` para arrancar `apps/web`.

1. Iniciar sesión con cualquier cuenta de owner ya existente. Confirmar que aparece el botón "Cerrar sesión" en `/dashboard`, darle clic, confirmar que vuelve a `/login` y que entrar a `/dashboard` directamente redirige a `/login` (la sesión ya no existe).
2. Iniciar sesión de nuevo. Ir a `/login`, salir, ir a `/olvide-contrasena`, pedir un enlace con un correo real de una cuenta que sí exista (por ejemplo `juanfe.gutierrez+aceptar@gmail.com`). Confirmar que llega el correo, hacer clic en el enlace real, confirmar que aterriza en `/restablecer-contrasena` con el formulario (no en la pantalla de "Enlace no válido"), poner una contraseña nueva, confirmar que aterriza en `/dashboard` o `/bienvenida` según el rol de esa cuenta, y que se puede volver a iniciar sesión después con la contraseña nueva.
3. Como empleado, confirmar también el botón "Cerrar sesión" en `/bienvenida`.
4. Como owner, ir a `/dashboard`, confirmar que aparece el enlace "Configuración" junto a cada organización, entrar, confirmar que muestra la política vigente actual.
5. Cambiar el salario mensual y guardar. Confirmar que la página muestra la política nueva (`vigente_desde` = hoy, nueva tarifa).
6. Ir a "Ver periodos" de esa misma organización, cerrar el periodo del mes actual (o cargarlo si ya existía), confirmar que el total liquidado usa la tarifa nueva.
7. Volver a "Configuración" e intentar cambiar la política otra vez — confirmar que si el periodo del mes actual ya quedó cerrado en el paso 6, la app muestra el mensaje de error esperado y no deja guardar.

- [ ] **Step 2: Reportar el resultado**

Confirmar explícitamente cada punto del Step 1 antes de dar la tarea por completa.

---

## Al terminar

Con esto, `apps/web` deja de depender de que el desarrollador resetee contraseñas o edite `work_policies` a mano por consola — los tres huecos básicos que bloqueaban que un dueño real usara la app sin ayuda quedan cerrados. Fuera de este plan quedan, para planes futuros: cambiar el correo de una cuenta, invitar a otro owner/admin, editar `regla_domingo`/`regla_festivo`, la app Android, y el ciclo de aprobación — ver la sección "Fuera de alcance" del spec.
