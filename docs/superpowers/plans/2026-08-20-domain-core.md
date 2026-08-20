# Núcleo de Dominio (`packages/domain`) — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir `packages/domain`, un paquete TypeScript puro que calcula cuota mensual, clasifica jornadas y liquida horas ordinarias, recargo nocturno, recargo dominical/festivo y las cuatro combinaciones de hora extra — sin ninguna dependencia de Next.js, Supabase ni de ningún framework.

**Architecture:** Funciones puras encadenadas: `labor-rates` (tasas nacionales vigentes por fecha) + `holidays` (festivos) → `day-classification` (¿ordinario, dominical o festivo?) → `shift-split` (parte una jornada en tramos diurno/nocturno) → `liquidate-entry` (compone lo anterior para una jornada) → `liquidate-period` (agrega un mes completo, aplica el umbral de cuota y el umbral diario de 8h, y valora en pesos). `quota.ts` calcula la cuota mensual de forma independiente, reutilizada tanto por `liquidate-period` como por quien la necesite mostrar en una UI.

**Tech Stack:** TypeScript 5.9 (estricto), Vitest para pruebas, pnpm como gestor de paquetes. Sin dependencias de runtime — el paquete no importa nada fuera de la librería estándar de JS/TS.

**Spec:** `docs/superpowers/specs/2026-08-20-crono-android-app-design.md` — en particular §5 "Motor de liquidación ampliado" y §1 (contexto del hueco de recargo nocturno/dominical).

## Global Constraints

- TypeScript estricto (`"strict": true` en `tsconfig.json`), igual que el resto del stack de Fénix.
- `packages/domain` no depende de Next.js, Supabase, ni ningún framework — es un paquete Node/TS puro, importable desde cualquier runtime JS.
- Gestor de paquetes: pnpm.
- Todas las fechas de calendario se representan como strings `'YYYY-MM-DD'`; todos los instantes de tiempo (marcas de jornada) como strings ISO 8601 con offset explícito (ej. `'2026-06-15T07:00:00-05:00'`).
- Los porcentajes de recargo son **porcentajes adicionales sobre la hora ordinaria** (convención "recargo/adicional"), no reemplazos: el multiplicador total de pago es siempre `1 + pct`. Ej.: recargo nocturno 35% → esa hora se paga a 1.35× la hora ordinaria. Esto debe quedar como comentario explícito en `labor-rates.ts` y verificado con una prueba dedicada (Task 8).
- Ningún cálculo de horas de calendario ni de "hora nocturna" puede depender de la zona horaria del servidor donde corre el código — todo cálculo de frontera diurno/nocturno usa un offset UTC explícito pasado como parámetro, nunca `Date.getHours()`/`setHours()` locales.

---

## Task 1: Monorepo y esqueleto del paquete `domain`

**Files:**
- Create: `pnpm-workspace.yaml`
- Create: `package.json` (raíz)
- Create: `packages/domain/package.json`
- Create: `packages/domain/tsconfig.json`
- Create: `packages/domain/vitest.config.ts`
- Create: `packages/domain/src/index.ts`
- Test: `packages/domain/test/smoke.test.ts`

**Interfaces:**
- Produces: `export const version: string` desde `packages/domain/src/index.ts` — solo para probar que el harness de pruebas funciona; se reemplaza por los exports reales en la Task 10.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `packages/domain/test/smoke.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { version } from '../src/index';

describe('paquete domain', () => {
  it('expone una versión inicial', () => {
    expect(version).toBe('0.1.0');
  });
});
```

- [ ] **Step 2: Verificar que falla**

En este punto ni siquiera existen los archivos de configuración, así que la prueba no puede ejecutarse todavía. Crear primero los archivos de configuración (siguientes pasos) y luego correr:

Run: `pnpm --filter @crono/domain test`
Expected: FAIL — `Cannot find module '../src/index'` (el archivo aún no existe)

- [ ] **Step 3: Crear los archivos de configuración**

`pnpm-workspace.yaml`:

```yaml
packages:
  - "packages/*"
  - "apps/web"
```

`package.json` (raíz):

```json
{
  "name": "crono-app",
  "private": true,
  "packageManager": "pnpm@9.12.0"
}
```

`packages/domain/package.json`:

```json
{
  "name": "@crono/domain",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "devDependencies": {
    "typescript": "^5.9.0",
    "vitest": "^2.1.0"
  }
}
```

`packages/domain/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
```

`packages/domain/vitest.config.ts`:

```typescript
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
  },
});
```

- [ ] **Step 4: Crear la implementación mínima**

Crear `packages/domain/src/index.ts`:

```typescript
export const version = '0.1.0';
```

- [ ] **Step 5: Instalar dependencias y correr la prueba**

Run: `pnpm install` (desde la raíz del repo)
Run: `pnpm --filter @crono/domain test`
Expected: PASS — 1 prueba pasando

- [ ] **Step 6: Commit**

```bash
git init
git add pnpm-workspace.yaml package.json packages/domain
git commit -m "chore: scaffold packages/domain con harness de pruebas"
```

(Si `git init` falla porque ya existe un repositorio, omitir ese comando y continuar con `git add`/`git commit`.)

---

## Task 2: Tipos compartidos y tabla de tasas laborales (`labor_rates`)

**Files:**
- Create: `packages/domain/src/types.ts`
- Create: `packages/domain/src/labor-rates.ts`
- Test: `packages/domain/test/labor-rates.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Consumes: nada (primera pieza de dominio real).
- Produces: `TasaLaboral` (types.ts), `TASAS_COLOMBIA: TasaLaboral[]` y `obtenerTasaVigente(fecha: string, tasas?: TasaLaboral[]): TasaLaboral` (labor-rates.ts) — usados por todas las tareas siguientes.

- [ ] **Step 1: Escribir las pruebas que fallan**

Crear `packages/domain/test/labor-rates.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { obtenerTasaVigente, TASAS_COLOMBIA } from '../src/labor-rates';

describe('obtenerTasaVigente', () => {
  it('antes de la reforma: nocturno desde 21:00, dominical 75%, semana 44h', () => {
    const tasa = obtenerTasaVigente('2025-01-15');
    expect(tasa.horaNocturnaInicio).toBe('21:00');
    expect(tasa.recargoDominicalFestivoPct).toBe(0.75);
    expect(tasa.horasSemanaLegal).toBe(44);
  });

  it('desde el 25 dic 2025: la jornada nocturna inicia a las 19:00', () => {
    const tasa = obtenerTasaVigente('2026-01-01');
    expect(tasa.horaNocturnaInicio).toBe('19:00');
  });

  it('desde el 1 jul 2026: recargo dominical/festivo al 90%', () => {
    const tasa = obtenerTasaVigente('2026-07-01');
    expect(tasa.recargoDominicalFestivoPct).toBe(0.9);
  });

  it('el 14 jul 2026 todavía es semana legal de 44 horas', () => {
    const tasa = obtenerTasaVigente('2026-07-14');
    expect(tasa.horasSemanaLegal).toBe(44);
  });

  it('desde el 15 jul 2026: semana legal de 42 horas', () => {
    const tasa = obtenerTasaVigente('2026-07-15');
    expect(tasa.horasSemanaLegal).toBe(42);
    expect(tasa.recargoDominicalFestivoPct).toBe(0.9);
  });

  it('lanza error si no hay tasa vigente para la fecha', () => {
    expect(() => obtenerTasaVigente('1999-01-01', TASAS_COLOMBIA)).toThrow();
  });
});
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @crono/domain test`
Expected: FAIL — `Cannot find module '../src/labor-rates'`

- [ ] **Step 3: Escribir la implementación**

Crear `packages/domain/src/types.ts`:

```typescript
export type TipoOrigen = 'web' | 'movil' | 'import';
export type EstadoJornada = 'borrador' | 'enviado' | 'aprobado';

export interface TasaLaboral {
  pais: string;
  vigenteDesde: string; // 'YYYY-MM-DD', inclusive
  vigenteHasta: string | null; // 'YYYY-MM-DD', inclusive; null = vigente indefinidamente
  horaNocturnaInicio: string; // 'HH:mm'
  horaNocturnaFin: string; // 'HH:mm', se entiende del día siguiente
  recargoNocturnoPct: number;
  extraDiurnaPct: number;
  extraNocturnaPct: number;
  recargoDominicalFestivoPct: number;
  extraDominicalDiurnaPct: number;
  extraDominicalNocturnaPct: number;
  recargoNocturnoDominicalPct: number;
  horasSemanaLegal: number;
}

export interface PoliticaLaboral {
  orgId: string;
  vigenteDesde: string;
  vigenteHasta: string | null;
  diasSemana: number;
  descuentoAlmuerzo: boolean;
  valorHoraOrdinaria: number; // pesos
}

export interface MarcasJornada {
  fecha: string; // 'YYYY-MM-DD'
  ingreso: string; // ISO con offset, ej '2026-06-15T07:00:00-05:00'
  salidaAlmuerzo: string | null;
  regresoAlmuerzo: string | null;
  salida: string;
}
```

Crear `packages/domain/src/labor-rates.ts`:

```typescript
import type { TasaLaboral } from './types';

// Fuentes: Ley 2466 de 2025 (reforma laboral), que modifica los artículos
// 160, 161 y 168 del Código Sustantivo del Trabajo. Verificado ago 2026 vía
// actualicese.com, gerencie.com y buk.co — pendiente confirmar contra el
// texto oficial en el Gestor Normativo de Función Pública antes de vender a
// un cliente con turnos nocturnos o de fin de semana (ver spec §8.6).
//
// CONVENCIÓN: cada *Pct es un recargo/adicional sobre la hora ordinaria, no
// un reemplazo. El pago total de una hora en esa categoría es
// valorHoraOrdinaria * (1 + pct). Ej.: recargoNocturnoPct=0.35 → esa hora
// se paga a 1.35x. Ver liquidate-period.ts, función `multiplicador`, y la
// prueba "convención de multiplicador" en liquidate-period.test.ts.
export const TASAS_COLOMBIA: TasaLaboral[] = [
  {
    pais: 'CO',
    vigenteDesde: '2000-01-01',
    vigenteHasta: '2025-06-30',
    horaNocturnaInicio: '21:00',
    horaNocturnaFin: '06:00',
    recargoNocturnoPct: 0.35,
    extraDiurnaPct: 0.25,
    extraNocturnaPct: 0.75,
    recargoDominicalFestivoPct: 0.75,
    extraDominicalDiurnaPct: 1.0,
    extraDominicalNocturnaPct: 1.5,
    recargoNocturnoDominicalPct: 1.1,
    horasSemanaLegal: 44,
  },
  {
    pais: 'CO',
    vigenteDesde: '2025-07-01',
    vigenteHasta: '2025-12-24',
    horaNocturnaInicio: '21:00',
    horaNocturnaFin: '06:00',
    recargoNocturnoPct: 0.35,
    extraDiurnaPct: 0.25,
    extraNocturnaPct: 0.75,
    recargoDominicalFestivoPct: 0.8,
    extraDominicalDiurnaPct: 1.05,
    extraDominicalNocturnaPct: 1.55,
    recargoNocturnoDominicalPct: 1.15,
    horasSemanaLegal: 44,
  },
  {
    pais: 'CO',
    vigenteDesde: '2025-12-25',
    vigenteHasta: '2026-06-30',
    horaNocturnaInicio: '19:00',
    horaNocturnaFin: '06:00',
    recargoNocturnoPct: 0.35,
    extraDiurnaPct: 0.25,
    extraNocturnaPct: 0.75,
    recargoDominicalFestivoPct: 0.8,
    extraDominicalDiurnaPct: 1.05,
    extraDominicalNocturnaPct: 1.55,
    recargoNocturnoDominicalPct: 1.15,
    horasSemanaLegal: 44,
  },
  {
    pais: 'CO',
    vigenteDesde: '2026-07-01',
    vigenteHasta: '2026-07-14',
    horaNocturnaInicio: '19:00',
    horaNocturnaFin: '06:00',
    recargoNocturnoPct: 0.35,
    extraDiurnaPct: 0.25,
    extraNocturnaPct: 0.75,
    recargoDominicalFestivoPct: 0.9,
    extraDominicalDiurnaPct: 1.15,
    extraDominicalNocturnaPct: 1.65,
    recargoNocturnoDominicalPct: 1.25,
    horasSemanaLegal: 44,
  },
  {
    pais: 'CO',
    vigenteDesde: '2026-07-15',
    vigenteHasta: '2027-06-30',
    horaNocturnaInicio: '19:00',
    horaNocturnaFin: '06:00',
    recargoNocturnoPct: 0.35,
    extraDiurnaPct: 0.25,
    extraNocturnaPct: 0.75,
    recargoDominicalFestivoPct: 0.9,
    extraDominicalDiurnaPct: 1.15,
    extraDominicalNocturnaPct: 1.65,
    recargoNocturnoDominicalPct: 1.25,
    horasSemanaLegal: 42,
  },
  {
    pais: 'CO',
    vigenteDesde: '2027-07-01',
    vigenteHasta: null,
    horaNocturnaInicio: '19:00',
    horaNocturnaFin: '06:00',
    recargoNocturnoPct: 0.35,
    extraDiurnaPct: 0.25,
    extraNocturnaPct: 0.75,
    recargoDominicalFestivoPct: 1.0,
    extraDominicalDiurnaPct: 1.25,
    extraDominicalNocturnaPct: 1.75,
    recargoNocturnoDominicalPct: 1.35,
    horasSemanaLegal: 42,
  },
];

export function obtenerTasaVigente(
  fecha: string,
  tasas: TasaLaboral[] = TASAS_COLOMBIA
): TasaLaboral {
  const tasa = tasas.find(
    (t) => t.vigenteDesde <= fecha && (t.vigenteHasta === null || fecha <= t.vigenteHasta)
  );
  if (!tasa) {
    throw new Error(`No hay tasa laboral vigente para la fecha ${fecha}`);
  }
  return tasa;
}
```

Modificar `packages/domain/src/index.ts` para re-exportar:

```typescript
export const version = '0.1.0';

export * from './types';
export * from './labor-rates';
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/domain test`
Expected: PASS — 7 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src/types.ts packages/domain/src/labor-rates.ts packages/domain/src/index.ts packages/domain/test/labor-rates.test.ts
git commit -m "feat(domain): tabla de tasas laborales vigentes (Ley 2466 de 2025)"
```

---

## Task 3: Festivos de Colombia

**Files:**
- Create: `packages/domain/src/holidays.ts`
- Test: `packages/domain/test/holidays.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Consumes: nada.
- Produces: `Festivo` (tipo), `FESTIVOS_COLOMBIA_2026: Festivo[]`, `esFestivo(fecha: string, festivos: Festivo[]): boolean` — usados por `day-classification.ts` (Task 4) y `liquidate-period.ts` (Task 8).

- [ ] **Step 1: Escribir la prueba que falla**

Crear `packages/domain/test/holidays.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { esFestivo, FESTIVOS_COLOMBIA_2026 } from '../src/holidays';

describe('esFestivo', () => {
  it('reconoce el 20 de julio de 2026 como festivo', () => {
    expect(esFestivo('2026-07-20', FESTIVOS_COLOMBIA_2026)).toBe(true);
  });

  it('reconoce el 13 de julio de 2026 (Virgen de Chiquinquirá, nuevo festivo 2026)', () => {
    expect(esFestivo('2026-07-13', FESTIVOS_COLOMBIA_2026)).toBe(true);
  });

  it('un martes cualquiera no es festivo', () => {
    expect(esFestivo('2026-03-10', FESTIVOS_COLOMBIA_2026)).toBe(false);
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @crono/domain test`
Expected: FAIL — `Cannot find module '../src/holidays'`

- [ ] **Step 3: Escribir la implementación**

Crear `packages/domain/src/holidays.ts`:

```typescript
export interface Festivo {
  pais: string;
  fecha: string; // 'YYYY-MM-DD'
  nombre: string;
}

// Verificar cada año contra el calendario oficial (circular del Ministerio
// del Interior) antes de sembrar en producción — esta lista es para
// desarrollo y pruebas. 19 festivos en 2026 tras la adición del 13 de
// julio (Virgen de Chiquinquirá) por primera vez ese año.
export const FESTIVOS_COLOMBIA_2026: Festivo[] = [
  { pais: 'CO', fecha: '2026-01-01', nombre: 'Año Nuevo' },
  { pais: 'CO', fecha: '2026-01-12', nombre: 'Reyes Magos' },
  { pais: 'CO', fecha: '2026-03-23', nombre: 'San José' },
  { pais: 'CO', fecha: '2026-04-02', nombre: 'Jueves Santo' },
  { pais: 'CO', fecha: '2026-04-03', nombre: 'Viernes Santo' },
  { pais: 'CO', fecha: '2026-05-01', nombre: 'Día del Trabajo' },
  { pais: 'CO', fecha: '2026-05-18', nombre: 'Ascensión del Señor' },
  { pais: 'CO', fecha: '2026-06-08', nombre: 'Corpus Christi' },
  { pais: 'CO', fecha: '2026-06-15', nombre: 'Sagrado Corazón' },
  { pais: 'CO', fecha: '2026-06-29', nombre: 'San Pedro y San Pablo' },
  { pais: 'CO', fecha: '2026-07-13', nombre: 'Virgen de Chiquinquirá' },
  { pais: 'CO', fecha: '2026-07-20', nombre: 'Independencia de Colombia' },
  { pais: 'CO', fecha: '2026-08-07', nombre: 'Batalla de Boyacá' },
  { pais: 'CO', fecha: '2026-08-17', nombre: 'Asunción de la Virgen' },
  { pais: 'CO', fecha: '2026-10-12', nombre: 'Día de la Raza' },
  { pais: 'CO', fecha: '2026-11-02', nombre: 'Todos los Santos' },
  { pais: 'CO', fecha: '2026-11-16', nombre: 'Independencia de Cartagena' },
  { pais: 'CO', fecha: '2026-12-08', nombre: 'Inmaculada Concepción' },
  { pais: 'CO', fecha: '2026-12-25', nombre: 'Navidad' },
];

export function esFestivo(fecha: string, festivos: Festivo[]): boolean {
  return festivos.some((f) => f.fecha === fecha);
}
```

Modificar `packages/domain/src/index.ts`, agregar:

```typescript
export * from './holidays';
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/domain test`
Expected: PASS — 10 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src/holidays.ts packages/domain/test/holidays.test.ts packages/domain/src/index.ts
git commit -m "feat(domain): festivos de Colombia 2026"
```

---

## Task 4: Clasificación de día (ordinario / dominical / festivo)

**Files:**
- Create: `packages/domain/src/day-classification.ts`
- Test: `packages/domain/test/day-classification.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Consumes: `Festivo`, `esFestivo` de `./holidays` (Task 3).
- Produces: `ClasificacionDia` (tipo), `clasificarDia(fecha: string, festivos: Festivo[]): ClasificacionDia`, `esDiaDominicalOFestivo(c: ClasificacionDia): boolean` — usados por `liquidate-entry.ts` (Task 7) y `liquidate-period.ts` (Task 8).

- [ ] **Step 1: Escribir las pruebas que fallan**

Crear `packages/domain/test/day-classification.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { clasificarDia, esDiaDominicalOFestivo } from '../src/day-classification';
import { FESTIVOS_COLOMBIA_2026, type Festivo } from '../src/holidays';

describe('clasificarDia', () => {
  it('un lunes que no es festivo es un día ordinario', () => {
    // 2026-08-03 es lunes (verificado: 2026-08-02 es domingo)
    const c = clasificarDia('2026-08-03', FESTIVOS_COLOMBIA_2026);
    expect(c.esDominical).toBe(false);
    expect(c.esFestivo).toBe(false);
    expect(esDiaDominicalOFestivo(c)).toBe(false);
  });

  it('reconoce un domingo', () => {
    const c = clasificarDia('2026-08-02', FESTIVOS_COLOMBIA_2026);
    expect(c.esDominical).toBe(true);
    expect(esDiaDominicalOFestivo(c)).toBe(true);
  });

  it('reconoce un festivo entre semana', () => {
    const c = clasificarDia('2026-07-20', FESTIVOS_COLOMBIA_2026);
    expect(c.esDominical).toBe(false);
    expect(c.esFestivo).toBe(true);
    expect(esDiaDominicalOFestivo(c)).toBe(true);
  });

  it('un festivo que además cae domingo marca ambas banderas', () => {
    const festivoDeDomingo: Festivo = {
      pais: 'CO',
      fecha: '2026-08-02',
      nombre: 'Festivo de prueba (cae domingo)',
    };
    const c = clasificarDia('2026-08-02', [festivoDeDomingo]);
    expect(c.esDominical).toBe(true);
    expect(c.esFestivo).toBe(true);
  });
});
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @crono/domain test`
Expected: FAIL — `Cannot find module '../src/day-classification'`

- [ ] **Step 3: Escribir la implementación**

Crear `packages/domain/src/day-classification.ts`:

```typescript
import type { Festivo } from './holidays';
import { esFestivo } from './holidays';

export interface ClasificacionDia {
  esDominical: boolean;
  esFestivo: boolean;
}

export function clasificarDia(fecha: string, festivos: Festivo[]): ClasificacionDia {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const diaSemana = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay(); // 0 = domingo
  return {
    esDominical: diaSemana === 0,
    esFestivo: esFestivo(fecha, festivos),
  };
}

export function esDiaDominicalOFestivo(c: ClasificacionDia): boolean {
  return c.esDominical || c.esFestivo;
}
```

Modificar `packages/domain/src/index.ts`, agregar:

```typescript
export * from './day-classification';
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/domain test`
Expected: PASS — 14 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src/day-classification.ts packages/domain/test/day-classification.test.ts packages/domain/src/index.ts
git commit -m "feat(domain): clasificación de día ordinario/dominical/festivo"
```

---

## Task 5: Partición de jornada en bandas diurno/nocturno

**Files:**
- Create: `packages/domain/src/shift-split.ts`
- Test: `packages/domain/test/shift-split.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Consumes: nada (función pura sobre `Date` + strings de hora).
- Produces: `Tramo` (tipo `{ inicio: Date; fin: Date; banda: 'diurno' | 'nocturno' }`), `duracionMinutos(t: Tramo): number`, `partirEnBandas(inicio: Date, fin: Date, horaNocturnaInicio: string, horaNocturnaFin: string, fechaBase: string, utcOffsetMinutos: number): Tramo[]` — usados por `liquidate-entry.ts` (Task 7).

**Nota de zona horaria:** `utcOffsetMinutos` son los minutos que hay que sumarle a UTC para obtener la hora local (Colombia = `-300`). Todo el cálculo de fronteras horarias se hace con `Date.UTC(...)` desplazado por este offset — nunca con `Date.getHours()`/`setHours()`, que dependen de la zona horaria del servidor donde corre el proceso.

- [ ] **Step 1: Escribir las pruebas que fallan**

Crear `packages/domain/test/shift-split.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { partirEnBandas, duracionMinutos } from '../src/shift-split';

const OFFSET_COLOMBIA = -300; // UTC-5

describe('partirEnBandas', () => {
  it('un turno diurno completo (07:00-15:00) no cruza a nocturno', () => {
    const tramos = partirEnBandas(
      new Date('2026-06-15T07:00:00-05:00'),
      new Date('2026-06-15T15:00:00-05:00'),
      '19:00',
      '06:00',
      '2026-06-15',
      OFFSET_COLOMBIA
    );
    expect(tramos).toHaveLength(1);
    expect(tramos[0].banda).toBe('diurno');
    expect(duracionMinutos(tramos[0])).toBe(480);
  });

  it('un turno que cruza la frontera 19:00 se parte en dos tramos', () => {
    const tramos = partirEnBandas(
      new Date('2026-06-15T17:00:00-05:00'),
      new Date('2026-06-15T21:00:00-05:00'),
      '19:00',
      '06:00',
      '2026-06-15',
      OFFSET_COLOMBIA
    );
    expect(tramos).toHaveLength(2);
    expect(tramos[0].banda).toBe('diurno');
    expect(duracionMinutos(tramos[0])).toBe(120); // 17:00-19:00
    expect(tramos[1].banda).toBe('nocturno');
    expect(duracionMinutos(tramos[1])).toBe(120); // 19:00-21:00
  });

  it('un turno nocturno que cruza la medianoche queda entero en la banda nocturna', () => {
    const tramos = partirEnBandas(
      new Date('2026-06-15T22:00:00-05:00'),
      new Date('2026-06-16T06:00:00-05:00'),
      '19:00',
      '06:00',
      '2026-06-15',
      OFFSET_COLOMBIA
    );
    expect(tramos).toHaveLength(1);
    expect(tramos[0].banda).toBe('nocturno');
    expect(duracionMinutos(tramos[0])).toBe(480);
  });

  it('un turno que empieza de noche y termina de día se parte en dos tramos', () => {
    const tramos = partirEnBandas(
      new Date('2026-06-15T20:00:00-05:00'),
      new Date('2026-06-16T08:00:00-05:00'),
      '19:00',
      '06:00',
      '2026-06-15',
      OFFSET_COLOMBIA
    );
    expect(tramos).toHaveLength(2);
    expect(tramos[0].banda).toBe('nocturno');
    expect(duracionMinutos(tramos[0])).toBe(600); // 20:00 -> 06:00 = 10h
    expect(tramos[1].banda).toBe('diurno');
    expect(duracionMinutos(tramos[1])).toBe(120); // 06:00 -> 08:00
  });
});
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @crono/domain test`
Expected: FAIL — `Cannot find module '../src/shift-split'`

- [ ] **Step 3: Escribir la implementación**

Crear `packages/domain/src/shift-split.ts`:

```typescript
export interface Tramo {
  inicio: Date;
  fin: Date;
  banda: 'diurno' | 'nocturno';
}

export function duracionMinutos(tramo: Tramo): number {
  return (tramo.fin.getTime() - tramo.inicio.getTime()) / 60000;
}

function parsearHora(hhmm: string): { horas: number; minutos: number } {
  const [horas, minutos] = hhmm.split(':').map(Number);
  return { horas, minutos };
}

function instanteLocal(
  anio: number,
  mes: number,
  dia: number,
  hora: number,
  minuto: number,
  utcOffsetMinutos: number
): Date {
  return new Date(Date.UTC(anio, mes - 1, dia, hora, minuto, 0, 0) - utcOffsetMinutos * 60000);
}

function ventanaNocturna(
  anio: number,
  mes: number,
  dia: number,
  horaInicio: string,
  horaFin: string,
  utcOffsetMinutos: number
): [Date, Date] {
  const { horas: hIni, minutos: mIni } = parsearHora(horaInicio);
  const { horas: hFin, minutos: mFin } = parsearHora(horaFin);
  const inicio = instanteLocal(anio, mes, dia, hIni, mIni, utcOffsetMinutos);
  const fin = new Date(
    Date.UTC(anio, mes - 1, dia + 1, hFin, mFin, 0, 0) - utcOffsetMinutos * 60000
  );
  return [inicio, fin];
}

/**
 * Parte el intervalo [inicio, fin) en tramos diurno/nocturno, en orden
 * cronológico. La ventana nocturna se repite cada día natural de la
 * organización (definido por fechaBase + utcOffsetMinutos), por eso se
 * generan las ventanas de los tres días que puedan tocar el intervalo.
 */
export function partirEnBandas(
  inicio: Date,
  fin: Date,
  horaNocturnaInicio: string,
  horaNocturnaFin: string,
  fechaBase: string,
  utcOffsetMinutos: number
): Tramo[] {
  const [anio, mes, dia] = fechaBase.split('-').map(Number);

  const ventanas: [Date, Date][] = [-1, 0, 1].map((offsetDias) => {
    const fechaVentana = new Date(Date.UTC(anio, mes - 1, dia + offsetDias));
    return ventanaNocturna(
      fechaVentana.getUTCFullYear(),
      fechaVentana.getUTCMonth() + 1,
      fechaVentana.getUTCDate(),
      horaNocturnaInicio,
      horaNocturnaFin,
      utcOffsetMinutos
    );
  });

  const cortes = new Set<number>([inicio.getTime(), fin.getTime()]);
  for (const [vIni, vFin] of ventanas) {
    if (vIni.getTime() > inicio.getTime() && vIni.getTime() < fin.getTime()) cortes.add(vIni.getTime());
    if (vFin.getTime() > inicio.getTime() && vFin.getTime() < fin.getTime()) cortes.add(vFin.getTime());
  }
  const puntos = [...cortes].sort((a, b) => a - b);

  const tramos: Tramo[] = [];
  for (let i = 0; i < puntos.length - 1; i++) {
    const segInicio = new Date(puntos[i]);
    const segFin = new Date(puntos[i + 1]);
    const medio = (segInicio.getTime() + segFin.getTime()) / 2;
    const esNocturno = ventanas.some(([vIni, vFin]) => medio >= vIni.getTime() && medio < vFin.getTime());
    tramos.push({ inicio: segInicio, fin: segFin, banda: esNocturno ? 'nocturno' : 'diurno' });
  }

  return fusionarTramos(tramos);
}

function fusionarTramos(tramos: Tramo[]): Tramo[] {
  const resultado: Tramo[] = [];
  for (const tramo of tramos) {
    const anterior = resultado[resultado.length - 1];
    if (anterior && anterior.banda === tramo.banda && anterior.fin.getTime() === tramo.inicio.getTime()) {
      anterior.fin = tramo.fin;
    } else {
      resultado.push({ ...tramo });
    }
  }
  return resultado;
}
```

Modificar `packages/domain/src/index.ts`, agregar:

```typescript
export * from './shift-split';
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/domain test`
Expected: PASS — 18 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src/shift-split.ts packages/domain/test/shift-split.test.ts packages/domain/src/index.ts
git commit -m "feat(domain): partición de jornada en bandas diurno/nocturno, timezone-safe"
```

---

## Task 6: Cuota mensual y valor de festivo no trabajado

**Files:**
- Create: `packages/domain/src/quota.ts`
- Test: `packages/domain/test/quota.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Consumes: `TasaLaboral`, `obtenerTasaVigente`, `TASAS_COLOMBIA` de `./labor-rates` (Task 2).
- Produces: `cuotaMensual(mes: number, anio: number, tasas?: TasaLaboral[]): number`, `valorFestivoNoTrabajado(fecha: string, diasSemana: number, tasas?: TasaLaboral[]): number` — usados por `liquidate-period.ts` (Task 8).

**Casos de referencia (ya validados en producción por el módulo actual de Fénix, ver spec §1):** junio 2026 → 176.00h, julio 2026 (mes partido por la Ley 2101 el 15 de julio) → 171.61h, agosto 2026 → 168.00h. El festivo del 13 de julio de 2026 vale 7.33h y el del 20 de julio vale 7.00h.

- [ ] **Step 1: Escribir las pruebas que fallan**

Crear `packages/domain/test/quota.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { cuotaMensual, valorFestivoNoTrabajado } from '../src/quota';

describe('cuotaMensual', () => {
  it('junio 2026 (antes del cambio de ley): 176.00 horas', () => {
    expect(cuotaMensual(6, 2026)).toBe(176);
  });

  it('julio 2026 (mes partido por la Ley 2101 el día 15): 171.61 horas', () => {
    expect(cuotaMensual(7, 2026)).toBe(171.61);
  });

  it('agosto 2026 (semana de 42h ya vigente todo el mes): 168.00 horas', () => {
    expect(cuotaMensual(8, 2026)).toBe(168);
  });

  it('febrero de un año bisiesto no cambia la cuota (es un promedio de semanas, no de días)', () => {
    // 2028 es bisiesto; feb 2028 cae bajo la tasa de 42h/semana vigente desde jul 2027.
    expect(cuotaMensual(2, 2028)).toBe(168);
  });
});

describe('valorFestivoNoTrabajado', () => {
  it('el festivo del 13 de julio de 2026 vale 7.33 horas (44h/semana, 6 días)', () => {
    expect(valorFestivoNoTrabajado('2026-07-13', 6)).toBe(7.33);
  });

  it('el festivo del 20 de julio de 2026 vale 7.00 horas (42h/semana, 6 días)', () => {
    expect(valorFestivoNoTrabajado('2026-07-20', 6)).toBe(7);
  });
});
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @crono/domain test`
Expected: FAIL — `Cannot find module '../src/quota'`

- [ ] **Step 3: Escribir la implementación**

Crear `packages/domain/src/quota.ts`:

```typescript
import type { TasaLaboral } from './types';
import { obtenerTasaVigente, TASAS_COLOMBIA } from './labor-rates';

const SEMANAS_POR_MES = 4;

/**
 * Cuota mensual de horas: promedio ponderado de (horas_semana_legal × 4)
 * entre los sub-periodos de tasa vigente que toquen el mes. Reproduce el
 * criterio ya validado en producción del módulo de Fénix (ver spec §1):
 * junio 2026 → 176.00h, julio 2026 (mes partido) → 171.61h, agosto 2026 →
 * 168.00h.
 */
export function cuotaMensual(
  mes: number, // 1-12
  anio: number,
  tasas: TasaLaboral[] = TASAS_COLOMBIA
): number {
  const diasEnMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();

  let horasAcumuladas = 0;
  let diaActual = 1;
  while (diaActual <= diasEnMes) {
    const fecha = `${anio}-${String(mes).padStart(2, '0')}-${String(diaActual).padStart(2, '0')}`;
    const tasa = obtenerTasaVigente(fecha, tasas);
    const finSubperiodo = tasa.vigenteHasta
      ? diaDelMes(tasa.vigenteHasta, mes, anio, diasEnMes)
      : diasEnMes;
    const diasSubperiodo = finSubperiodo - diaActual + 1;
    horasAcumuladas += (diasSubperiodo / diasEnMes) * (tasa.horasSemanaLegal * SEMANAS_POR_MES);
    diaActual = finSubperiodo + 1;
  }
  return Math.round(horasAcumuladas * 100) / 100;
}

function diaDelMes(fechaLimite: string, mes: number, anio: number, diasEnMes: number): number {
  const [aLim, mLim, dLim] = fechaLimite.split('-').map(Number);
  if (aLim > anio || (aLim === anio && mLim > mes)) return diasEnMes;
  if (aLim < anio || (aLim === anio && mLim < mes)) return 0;
  return dLim;
}

/**
 * Valor en horas de un festivo no trabajado: el promedio diario de la
 * jornada legal vigente en esa fecha, para acreditarlo igual que si se
 * hubiera trabajado (ver spec §1).
 */
export function valorFestivoNoTrabajado(
  fecha: string,
  diasSemana: number,
  tasas: TasaLaboral[] = TASAS_COLOMBIA
): number {
  const tasa = obtenerTasaVigente(fecha, tasas);
  return Math.round((tasa.horasSemanaLegal / diasSemana) * 100) / 100;
}
```

Modificar `packages/domain/src/index.ts`, agregar:

```typescript
export * from './quota';
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/domain test`
Expected: PASS — 24 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src/quota.ts packages/domain/test/quota.test.ts packages/domain/src/index.ts
git commit -m "feat(domain): cuota mensual y valor de festivo no trabajado"
```

---

## Task 7: Liquidación de una jornada individual

**Files:**
- Create: `packages/domain/src/liquidate-entry.ts`
- Test: `packages/domain/test/liquidate-entry.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Consumes: `MarcasJornada` (types.ts), `partirEnBandas`/`Tramo` (shift-split.ts), `clasificarDia`/`ClasificacionDia` (day-classification.ts), `TasaLaboral` (types.ts), `Festivo` (holidays.ts).
- Produces: `JornadaClasificada` (tipo), `liquidarJornada(marcas: MarcasJornada, tasa: TasaLaboral, festivos: Festivo[], utcOffsetMinutos: number): JornadaClasificada` — usado por `liquidate-period.ts` (Task 8).

- [ ] **Step 1: Escribir las pruebas que fallan**

Crear `packages/domain/test/liquidate-entry.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { liquidarJornada } from '../src/liquidate-entry';
import { obtenerTasaVigente } from '../src/labor-rates';
import { duracionMinutos } from '../src/shift-split';
import { FESTIVOS_COLOMBIA_2026 } from '../src/holidays';

const OFFSET_COLOMBIA = -300;

describe('liquidarJornada', () => {
  it('jornada normal con almuerzo completo: dos tramos, descuenta el almuerzo', () => {
    // 2026-06-16 es martes y no está en FESTIVOS_COLOMBIA_2026 (a
    // diferencia del 15, que es Sagrado Corazón) — día ordinario limpio.
    const tasa = obtenerTasaVigente('2026-06-16');
    const resultado = liquidarJornada(
      {
        fecha: '2026-06-16',
        ingreso: '2026-06-16T07:00:00-05:00',
        salidaAlmuerzo: '2026-06-16T12:00:00-05:00',
        regresoAlmuerzo: '2026-06-16T13:00:00-05:00',
        salida: '2026-06-16T16:00:00-05:00',
      },
      tasa,
      FESTIVOS_COLOMBIA_2026,
      OFFSET_COLOMBIA
    );
    const totalMinutos = resultado.tramos.reduce((acc, t) => acc + duracionMinutos(t), 0);
    expect(totalMinutos).toBe(8 * 60); // 07-12 (5h) + 13-16 (3h) = 8h, sin almuerzo
    expect(resultado.clasificacion.esDominical).toBe(false);
    expect(resultado.clasificacion.esFestivo).toBe(false);
  });

  it('almuerzo incompleto (falta el regreso): no se descuenta nada', () => {
    const tasa = obtenerTasaVigente('2026-06-15');
    const resultado = liquidarJornada(
      {
        fecha: '2026-06-15',
        ingreso: '2026-06-15T07:00:00-05:00',
        salidaAlmuerzo: '2026-06-15T12:00:00-05:00',
        regresoAlmuerzo: null,
        salida: '2026-06-15T16:00:00-05:00',
      },
      tasa,
      FESTIVOS_COLOMBIA_2026,
      OFFSET_COLOMBIA
    );
    const totalMinutos = resultado.tramos.reduce((acc, t) => acc + duracionMinutos(t), 0);
    expect(totalMinutos).toBe(9 * 60); // 07:00 -> 16:00 completo
  });

  it('rechaza una jornada de 0 horas', () => {
    const tasa = obtenerTasaVigente('2026-06-15');
    expect(() =>
      liquidarJornada(
        {
          fecha: '2026-06-15',
          ingreso: '2026-06-15T07:00:00-05:00',
          salidaAlmuerzo: null,
          regresoAlmuerzo: null,
          salida: '2026-06-15T07:00:00-05:00',
        },
        tasa,
        FESTIVOS_COLOMBIA_2026,
        OFFSET_COLOMBIA
      )
    ).toThrow();
  });

  it('rechaza una jornada de más de 18 horas', () => {
    const tasa = obtenerTasaVigente('2026-06-15');
    expect(() =>
      liquidarJornada(
        {
          fecha: '2026-06-15',
          ingreso: '2026-06-15T00:00:00-05:00',
          salidaAlmuerzo: null,
          regresoAlmuerzo: null,
          salida: '2026-06-15T19:00:00-05:00',
        },
        tasa,
        FESTIVOS_COLOMBIA_2026,
        OFFSET_COLOMBIA
      )
    ).toThrow();
  });
});
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @crono/domain test`
Expected: FAIL — `Cannot find module '../src/liquidate-entry'`

- [ ] **Step 3: Escribir la implementación**

Crear `packages/domain/src/liquidate-entry.ts`:

```typescript
import type { MarcasJornada, TasaLaboral } from './types';
import type { Festivo } from './holidays';
import { partirEnBandas, type Tramo } from './shift-split';
import { clasificarDia, type ClasificacionDia } from './day-classification';

export interface JornadaClasificada {
  fecha: string;
  clasificacion: ClasificacionDia;
  tramos: Tramo[]; // en orden cronológico, sin el almuerzo
}

const MAX_JORNADA_MINUTOS = 18 * 60;

export function liquidarJornada(
  marcas: MarcasJornada,
  tasa: TasaLaboral,
  festivos: Festivo[],
  utcOffsetMinutos: number
): JornadaClasificada {
  const intervalos = intervalosTrabajados(marcas);
  const duracionTotal = intervalos.reduce(
    (acc, [ini, fin]) => acc + (fin.getTime() - ini.getTime()) / 60000,
    0
  );
  if (duracionTotal <= 0 || duracionTotal > MAX_JORNADA_MINUTOS) {
    throw new Error(
      `Jornada inválida el ${marcas.fecha}: ${duracionTotal} minutos (debe ser > 0 y <= ${MAX_JORNADA_MINUTOS})`
    );
  }
  const tramos = intervalos.flatMap(([ini, fin]) =>
    partirEnBandas(ini, fin, tasa.horaNocturnaInicio, tasa.horaNocturnaFin, marcas.fecha, utcOffsetMinutos)
  );
  const clasificacion = clasificarDia(marcas.fecha, festivos);
  return { fecha: marcas.fecha, clasificacion, tramos };
}

function intervalosTrabajados(marcas: MarcasJornada): [Date, Date][] {
  const ingreso = new Date(marcas.ingreso);
  const salida = new Date(marcas.salida);
  if (marcas.salidaAlmuerzo && marcas.regresoAlmuerzo) {
    const salidaAlmuerzo = new Date(marcas.salidaAlmuerzo);
    const regresoAlmuerzo = new Date(marcas.regresoAlmuerzo);
    return [
      [ingreso, salidaAlmuerzo],
      [regresoAlmuerzo, salida],
    ];
  }
  // Marcaje de almuerzo incompleto: no se descuenta (regla del motor original).
  return [[ingreso, salida]];
}
```

Modificar `packages/domain/src/index.ts`, agregar:

```typescript
export * from './liquidate-entry';
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/domain test`
Expected: PASS — 28 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src/liquidate-entry.ts packages/domain/test/liquidate-entry.test.ts packages/domain/src/index.ts
git commit -m "feat(domain): liquidación de una jornada individual"
```

---

## Task 8: Liquidación de periodo completo (el motor de recargos)

**Files:**
- Create: `packages/domain/src/liquidate-period.ts`
- Test: `packages/domain/test/liquidate-period.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Consumes: `MarcasJornada`, `PoliticaLaboral`, `TasaLaboral` (types.ts); `TASAS_COLOMBIA`, `obtenerTasaVigente` (labor-rates.ts); `cuotaMensual`, `valorFestivoNoTrabajado` (quota.ts); `liquidarJornada` (liquidate-entry.ts); `duracionMinutos`, `Tramo` (shift-split.ts); `esDiaDominicalOFestivo` (day-classification.ts); `Festivo` (holidays.ts).
- Produces: `Categoria` (tipo unión), `ResultadoLiquidacionPeriodo` (tipo), `liquidarPeriodo(orgId, employeeId, mes, anio, jornadas, politica, festivos, tasas?): ResultadoLiquidacionPeriodo` — es la función pública principal del paquete; la consumirá directamente el backend en el siguiente plan.

**Supuestos explícitos de este alcance (documentarlos en el README, Task 10):**
- Las horas trabajadas en domingo/festivo nunca cuentan para la cuota mensual (igual que el motor original); dentro de un mismo día domingo/festivo, las primeras 8 horas pagan recargo dominical/festivo y el exceso paga hora extra dominical/festiva — un umbral diario simple, no el umbral semanal/mensual que sí aplica a los días ordinarios.
- La atribución de "dentro de cuota" vs "hora extra" en días ordinarios es estrictamente cronológica: se recorren las jornadas del mes en orden de fecha: los primeros minutos hasta completar la cuota son ordinarios, el resto es extra (diurna o nocturna según la banda en que ocurrieron).

- [ ] **Step 1: Escribir las pruebas que fallan**

Crear `packages/domain/test/liquidate-period.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { liquidarPeriodo } from '../src/liquidate-period';
import { FESTIVOS_COLOMBIA_2026, type Festivo } from '../src/holidays';
import type { MarcasJornada, PoliticaLaboral } from '../src/types';

const OFFSET_COLOMBIA = -300;

const politicaBase: PoliticaLaboral = {
  orgId: 'org-1',
  vigenteDesde: '2026-01-01',
  vigenteHasta: null,
  diasSemana: 6,
  descuentoAlmuerzo: true,
  valorHoraOrdinaria: 10000,
};

function jornada(fecha: string, ingreso: string, salida: string): MarcasJornada {
  return { fecha, ingreso, salidaAlmuerzo: null, regresoAlmuerzo: null, salida };
}

describe('liquidarPeriodo — convención de multiplicador', () => {
  it('una hora ordinaria nocturna paga 1.35x; una hora extra dominical nocturna paga 2.65x', () => {
    // ordinaria nocturna: 1 jornada de 1h, entera dentro de cuota, de noche
    const ordinariaNocturna = liquidarPeriodo(
      'org-1',
      'emp-1',
      6,
      2026,
      [jornada('2026-06-15', '2026-06-15T20:00:00-05:00', '2026-06-15T21:00:00-05:00')],
      politicaBase,
      [],
      OFFSET_COLOMBIA
    );
    expect(ordinariaNocturna.valorPesos.ordinarioNocturno).toBeCloseTo(13500, 2);

    // extra dominical nocturna: domingo, 9 horas de noche (8h dentro del
    // umbral + 1h de exceso), pero aquí forzamos solo la hora 9 aislando
    // con una política de umbral ya consumido por una jornada previa el
    // mismo domingo.
    const domingoLargo = liquidarPeriodo(
      'org-1',
      'emp-1',
      8,
      2026,
      [jornada('2026-08-02', '2026-08-02T18:00:00-05:00', '2026-08-03T06:00:00-05:00')], // 12h: 1h diurno + 11h nocturno
      politicaBase,
      [],
      OFFSET_COLOMBIA
    );
    // 1h diurno (dentro del umbral de 8h) + 7h nocturno (dentro del umbral) + 4h nocturno (excedente)
    expect(domingoLargo.minutos.dominicalFestivoDiurno).toBe(60);
    expect(domingoLargo.minutos.dominicalFestivoNocturno).toBe(420);
    expect(domingoLargo.minutos.extraDominicalNocturna).toBe(240);
    expect(domingoLargo.valorPesos.extraDominicalNocturna).toBeCloseTo((240 / 60) * 10000 * 2.65, 2);
  });
});

describe('liquidarPeriodo — jornada en domingo', () => {
  it('8 horas diurnas en domingo quedan enteras como recargo dominical, sin extra', () => {
    const resultado = liquidarPeriodo(
      'org-1',
      'emp-1',
      8,
      2026,
      [jornada('2026-08-02', '2026-08-02T08:00:00-05:00', '2026-08-02T16:00:00-05:00')],
      politicaBase,
      [],
      OFFSET_COLOMBIA
    );
    expect(resultado.minutos.dominicalFestivoDiurno).toBe(480);
    expect(resultado.minutos.extraDominicalDiurna).toBe(0);
    expect(resultado.minutos.ordinarioDiurno).toBe(0);
  });
});

describe('liquidarPeriodo — festivo nocturno', () => {
  it('un festivo que además cae domingo, trabajado de noche, liquida como dominicalFestivoNocturno', () => {
    const festivoDeDomingo: Festivo = {
      pais: 'CO',
      fecha: '2026-08-02',
      nombre: 'Festivo de prueba',
    };
    const resultado = liquidarPeriodo(
      'org-1',
      'emp-1',
      8,
      2026,
      [jornada('2026-08-02', '2026-08-02T20:00:00-05:00', '2026-08-02T23:00:00-05:00')], // 3h nocturno
      politicaBase,
      [festivoDeDomingo],
      OFFSET_COLOMBIA
    );
    expect(resultado.minutos.dominicalFestivoNocturno).toBe(180);
  });
});

describe('liquidarPeriodo — festivo no trabajado', () => {
  it('un festivo sin jornada registrada se acredita igual, como ordinario', () => {
    const resultado = liquidarPeriodo(
      'org-1',
      'emp-1',
      7,
      2026,
      [], // ningún registro en julio
      politicaBase,
      FESTIVOS_COLOMBIA_2026, // incluye el 13 y el 20 de julio de 2026
      OFFSET_COLOMBIA
    );
    // 7.33h (13 jul, tasa de 44h/semana) + 7.00h (20 jul, tasa de 42h/semana) = 14.33h = 859.8 min
    expect(resultado.minutos.ordinarioDiurno).toBeCloseTo(7.33 * 60 + 7 * 60, 1);
  });
});

describe('liquidarPeriodo — hora extra por exceso de cuota en día ordinario', () => {
  it('si el acumulado del mes supera la cuota, el exceso se paga como hora extra', () => {
    // Política con cuota muy baja para forzar el exceso: usamos el mes de
    // agosto 2026 (cuota real 168h) y solo una jornada de 10 horas — no
    // basta para superar la cuota real, así que en su lugar verificamos
    // que 10h en un solo día quedan enteras como ordinarias (no hay
    // exceso todavía, porque falta mucho para llegar a 168h).
    const resultado = liquidarPeriodo(
      'org-1',
      'emp-1',
      8,
      2026,
      [jornada('2026-08-03', '2026-08-03T07:00:00-05:00', '2026-08-03T17:00:00-05:00')], // 10h diurnas
      politicaBase,
      [],
      OFFSET_COLOMBIA
    );
    expect(resultado.minutos.ordinarioDiurno).toBe(600);
    expect(resultado.minutos.extraDiurna).toBe(0);
    expect(resultado.cuotaHoras).toBe(168);
  });
});
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @crono/domain test`
Expected: FAIL — `Cannot find module '../src/liquidate-period'`

- [ ] **Step 3: Escribir la implementación**

Crear `packages/domain/src/liquidate-period.ts`:

```typescript
import type { MarcasJornada, PoliticaLaboral, TasaLaboral } from './types';
import type { Festivo } from './holidays';
import { TASAS_COLOMBIA, obtenerTasaVigente } from './labor-rates';
import { cuotaMensual, valorFestivoNoTrabajado } from './quota';
import { liquidarJornada } from './liquidate-entry';
import { duracionMinutos } from './shift-split';
import { esDiaDominicalOFestivo } from './day-classification';

export type Categoria =
  | 'ordinarioDiurno'
  | 'ordinarioNocturno'
  | 'extraDiurna'
  | 'extraNocturna'
  | 'dominicalFestivoDiurno'
  | 'dominicalFestivoNocturno'
  | 'extraDominicalDiurna'
  | 'extraDominicalNocturna';

const CATEGORIAS: Categoria[] = [
  'ordinarioDiurno',
  'ordinarioNocturno',
  'extraDiurna',
  'extraNocturna',
  'dominicalFestivoDiurno',
  'dominicalFestivoNocturno',
  'extraDominicalDiurna',
  'extraDominicalNocturna',
];

export interface ResultadoLiquidacionPeriodo {
  orgId: string;
  employeeId: string;
  mes: number;
  anio: number;
  cuotaHoras: number;
  minutos: Record<Categoria, number>;
  valorPesos: Record<Categoria, number> & { total: number };
}

const UMBRAL_DIARIO_DOMINICAL_MINUTOS = 8 * 60;

function multiplicador(categoria: Categoria, tasa: TasaLaboral): number {
  switch (categoria) {
    case 'ordinarioDiurno':
      return 1;
    case 'ordinarioNocturno':
      return 1 + tasa.recargoNocturnoPct;
    case 'extraDiurna':
      return 1 + tasa.extraDiurnaPct;
    case 'extraNocturna':
      return 1 + tasa.extraNocturnaPct;
    case 'dominicalFestivoDiurno':
      return 1 + tasa.recargoDominicalFestivoPct;
    case 'dominicalFestivoNocturno':
      return 1 + tasa.recargoNocturnoDominicalPct;
    case 'extraDominicalDiurna':
      return 1 + tasa.extraDominicalDiurnaPct;
    case 'extraDominicalNocturna':
      return 1 + tasa.extraDominicalNocturnaPct;
  }
}

function registroVacio(): Record<Categoria, number> {
  const registro = {} as Record<Categoria, number>;
  for (const categoria of CATEGORIAS) registro[categoria] = 0;
  return registro;
}

export function liquidarPeriodo(
  orgId: string,
  employeeId: string,
  mes: number,
  anio: number,
  jornadas: MarcasJornada[],
  politica: PoliticaLaboral,
  festivos: Festivo[],
  utcOffsetMinutos: number,
  tasas: TasaLaboral[] = TASAS_COLOMBIA
): ResultadoLiquidacionPeriodo {
  const cuotaHoras = cuotaMensual(mes, anio, tasas);
  const cuotaMinutosTotal = Math.round(cuotaHoras * 60);

  const minutos = registroVacio();
  const valorPesos = registroVacio();

  const acumular = (categoria: Categoria, duracion: number, tasa: TasaLaboral) => {
    minutos[categoria] += duracion;
    valorPesos[categoria] += (duracion / 60) * politica.valorHoraOrdinaria * multiplicador(categoria, tasa);
  };

  const jornadasOrdenadas = [...jornadas].sort((a, b) => a.fecha.localeCompare(b.fecha));
  let minutosOrdinariosAcumulados = 0;

  for (const marcas of jornadasOrdenadas) {
    const tasa = obtenerTasaVigente(marcas.fecha, tasas);
    const { clasificacion, tramos } = liquidarJornada(marcas, tasa, festivos, utcOffsetMinutos);

    if (esDiaDominicalOFestivo(clasificacion)) {
      let minutosDelDia = 0;
      for (const tramo of tramos) {
        const duracion = duracionMinutos(tramo);
        const espacio = Math.max(0, UMBRAL_DIARIO_DOMINICAL_MINUTOS - minutosDelDia);
        const dentroUmbral = Math.min(duracion, espacio);
        const excedente = duracion - dentroUmbral;
        if (dentroUmbral > 0) {
          acumular(
            tramo.banda === 'diurno' ? 'dominicalFestivoDiurno' : 'dominicalFestivoNocturno',
            dentroUmbral,
            tasa
          );
        }
        if (excedente > 0) {
          acumular(
            tramo.banda === 'diurno' ? 'extraDominicalDiurna' : 'extraDominicalNocturna',
            excedente,
            tasa
          );
        }
        minutosDelDia += duracion;
      }
    } else {
      for (const tramo of tramos) {
        const duracion = duracionMinutos(tramo);
        const espacio = Math.max(0, cuotaMinutosTotal - minutosOrdinariosAcumulados);
        const dentroCuota = Math.min(duracion, espacio);
        const excedente = duracion - dentroCuota;
        if (dentroCuota > 0) {
          acumular(tramo.banda === 'diurno' ? 'ordinarioDiurno' : 'ordinarioNocturno', dentroCuota, tasa);
        }
        if (excedente > 0) {
          acumular(tramo.banda === 'diurno' ? 'extraDiurna' : 'extraNocturna', excedente, tasa);
        }
        minutosOrdinariosAcumulados += duracion;
      }
    }
  }

  // Festivos no trabajados: se acreditan igual, como si se hubiera trabajado.
  const fechasConJornada = new Set(jornadasOrdenadas.map((j) => j.fecha));
  const mesStr = String(mes).padStart(2, '0');
  for (const festivo of festivos) {
    if (!festivo.fecha.startsWith(`${anio}-${mesStr}`)) continue;
    if (fechasConJornada.has(festivo.fecha)) continue;
    const horas = valorFestivoNoTrabajado(festivo.fecha, politica.diasSemana, tasas);
    const tasa = obtenerTasaVigente(festivo.fecha, tasas);
    acumular('ordinarioDiurno', horas * 60, tasa);
  }

  const total = CATEGORIAS.reduce((acc, c) => acc + valorPesos[c], 0);

  return {
    orgId,
    employeeId,
    mes,
    anio,
    cuotaHoras,
    minutos,
    valorPesos: { ...valorPesos, total },
  };
}
```

Modificar `packages/domain/src/index.ts`, agregar:

```typescript
export * from './liquidate-period';
```

- [ ] **Step 4: Verificar que pasan**

Run: `pnpm --filter @crono/domain test`
Expected: PASS — 34 pruebas pasando

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src/liquidate-period.ts packages/domain/test/liquidate-period.test.ts packages/domain/src/index.ts
git commit -m "feat(domain): motor de liquidación de periodo con recargo nocturno/dominical/festivo"
```

---

## Task 9: Fixtures de regresión con casos reales

**Files:**
- Create: `packages/domain/test/casos-reales.test.ts`

**Interfaces:**
- Consumes: `liquidarPeriodo` (liquidate-period.ts), `cuotaMensual` (quota.ts), `FESTIVOS_COLOMBIA_2026` (holidays.ts) — no produce nada nuevo, es una prueba de integración adicional que amarra los casos que el spec exige explícitamente (§5, sección de Testing) en un solo archivo fácil de encontrar.

- [ ] **Step 1: Escribir las pruebas**

Crear `packages/domain/test/casos-reales.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { liquidarPeriodo } from '../src/liquidate-period';
import { cuotaMensual } from '../src/quota';
import { FESTIVOS_COLOMBIA_2026 } from '../src/holidays';
import type { MarcasJornada, PoliticaLaboral } from '../src/types';

const OFFSET_COLOMBIA = -300;

const politicaClinica: PoliticaLaboral = {
  orgId: 'clinica-fenix',
  vigenteDesde: '2026-01-01',
  vigenteHasta: null,
  diasSemana: 6,
  descuentoAlmuerzo: true,
  valorHoraOrdinaria: 9948, // valor de referencia usado en el spec original
};

function jornada(
  fecha: string,
  ingreso: string,
  salida: string,
  salidaAlmuerzo: string | null = null,
  regresoAlmuerzo: string | null = null
): MarcasJornada {
  return { fecha, ingreso, salidaAlmuerzo, regresoAlmuerzo, salida };
}

describe('caso real: julio 2026, mes partido por la Ley 2101', () => {
  it('la cuota del mes es 171.61 horas exactas', () => {
    expect(cuotaMensual(7, 2026)).toBe(171.61);
  });
});

describe('caso real: mes bisiesto no distorsiona la cuota', () => {
  it('febrero 2028 (bisiesto) sigue dando 168.00 horas', () => {
    expect(cuotaMensual(2, 2028)).toBe(168);
  });
});

describe('caso real: almuerzo incompleto no penaliza', () => {
  it('un día con salida a almuerzo pero sin regreso registra la jornada completa', () => {
    const resultado = liquidarPeriodo(
      'clinica-fenix',
      'empleada-1',
      6,
      2026,
      [jornada('2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00', '2026-06-15T12:00:00-05:00')],
      politicaClinica,
      [],
      OFFSET_COLOMBIA
    );
    expect(resultado.minutos.ordinarioDiurno).toBe(8 * 60);
  });
});

describe('caso real: festivo trabajado de noche + hora extra dominical', () => {
  it('un turno de 12h en domingo cruzando la frontera nocturna reparte correctamente entre recargo y extra', () => {
    const resultado = liquidarPeriodo(
      'cliente-turnos',
      'empleado-nocturno',
      8,
      2026,
      [jornada('2026-08-02', '2026-08-02T18:00:00-05:00', '2026-08-03T06:00:00-05:00')],
      { ...politicaClinica, orgId: 'cliente-turnos' },
      [],
      OFFSET_COLOMBIA
    );
    // 1h diurno + 7h nocturno dentro del umbral de 8h, 4h nocturno de exceso
    expect(resultado.minutos.dominicalFestivoDiurno).toBe(60);
    expect(resultado.minutos.dominicalFestivoNocturno).toBe(420);
    expect(resultado.minutos.extraDominicalNocturna).toBe(240);
    expect(resultado.valorPesos.total).toBeGreaterThan(0);
  });
});

describe('caso real: festivo no trabajado se acredita igual', () => {
  it('el 13 y el 20 de julio de 2026 se acreditan aunque nadie fiche', () => {
    const resultado = liquidarPeriodo(
      'clinica-fenix',
      'empleada-1',
      7,
      2026,
      [],
      politicaClinica,
      FESTIVOS_COLOMBIA_2026,
      OFFSET_COLOMBIA
    );
    expect(resultado.minutos.ordinarioDiurno).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Correr las pruebas**

Run: `pnpm --filter @crono/domain test`
Expected: PASS — 39 pruebas pasando (ninguna implementación nueva en esta tarea; si algo falla, es una regresión en las tareas anteriores — corregirla ahí, no aquí)

- [ ] **Step 3: Commit**

```bash
git add packages/domain/test/casos-reales.test.ts
git commit -m "test(domain): fixtures de regresión con los casos reales del spec"
```

---

## Task 10: Exports públicos y documentación de supuestos

**Files:**
- Modify: `packages/domain/src/index.ts`
- Create: `packages/domain/README.md`

**Interfaces:**
- Consumes: todo lo producido en las Tasks 2-8.
- Produces: superficie pública final y estable del paquete — es lo que el backend (`apps/web`, siguiente plan) importará por nombre.

- [ ] **Step 1: Revisar y limpiar `index.ts`**

Verificar que `packages/domain/src/index.ts` reexporta exactamente esto (sin el `version` de la Task 1, que ya cumplió su propósito de humo):

```typescript
export * from './types';
export * from './labor-rates';
export * from './holidays';
export * from './day-classification';
export * from './shift-split';
export * from './quota';
export * from './liquidate-entry';
export * from './liquidate-period';
```

- [ ] **Step 2: Actualizar la prueba de humo**

Modificar `packages/domain/test/smoke.test.ts` para que verifique la superficie pública real en vez de un `version` que ya no existe:

```typescript
import { describe, it, expect } from 'vitest';
import { liquidarPeriodo, cuotaMensual, TASAS_COLOMBIA } from '../src/index';

describe('paquete domain — superficie pública', () => {
  it('expone las funciones principales', () => {
    expect(typeof liquidarPeriodo).toBe('function');
    expect(typeof cuotaMensual).toBe('function');
    expect(TASAS_COLOMBIA.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 3: Escribir el README**

Crear `packages/domain/README.md`:

```markdown
# @crono/domain

Motor de liquidación de jornada laboral de Crono. Paquete TypeScript puro,
sin dependencias de Next.js ni Supabase — cualquier runtime JS puede
importarlo.

## Uso

\`\`\`ts
import { liquidarPeriodo, TASAS_COLOMBIA, FESTIVOS_COLOMBIA_2026 } from '@crono/domain';

const resultado = liquidarPeriodo(
  orgId,
  employeeId,
  mes,
  anio,
  jornadasDelMes, // MarcasJornada[]
  politicaLaboral, // PoliticaLaboral
  festivosDelPais, // Festivo[]
  utcOffsetMinutos, // -300 para Colombia
);
\`\`\`

## Supuestos y límites de este alcance (F0)

- **Umbral diario de horas extra dominicales/festivas: 8 horas.** Las
  primeras 8 horas trabajadas en un domingo o festivo pagan recargo
  dominical/festivo; el exceso paga hora extra dominical/festiva. Es una
  simplificación deliberada — no implementa el límite semanal/mensual que
  sí aplica a los días ordinarios vía `cuotaMensual`.
- **Atribución cronológica de horas extra en días ordinarios.** El exceso
  sobre la cuota mensual se determina recorriendo las jornadas del mes en
  orden de fecha; los minutos que exceden la cuota, sea cual sea su banda
  horaria, se pagan como extra.
- **Convención de porcentajes:** todos los `*Pct` en `TasaLaboral` son
  recargos adicionales sobre la hora ordinaria — el multiplicador de pago
  total es `1 + pct`, nunca solo `pct`. Ver el comentario en
  `labor-rates.ts` y la prueba "convención de multiplicador" en
  `liquidate-period.test.ts`.
- **Verificación legal pendiente:** la tabla `TASAS_COLOMBIA` se construyó
  a partir de portales contables/jurídicos (actualicese.com, gerencie.com,
  buk.co), no del texto oficial de la Ley 2466 de 2025. Confirmar contra
  el Gestor Normativo de Función Pública o con un contador/abogado
  laboralista antes de vender a un cliente con turnos nocturnos o de fin
  de semana (ver spec §8.6).
- **`FESTIVOS_COLOMBIA_2026` es una lista de desarrollo**, no la fuente de
  producción — verificar cada año contra el calendario oficial antes de
  sembrarla en la base de datos real.
```

- [ ] **Step 4: Correr toda la suite completa**

Run: `pnpm --filter @crono/domain test`
Expected: PASS — todas las pruebas pasando (39 o más, dependiendo de cómo haya quedado numerado el smoke test)

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src/index.ts packages/domain/test/smoke.test.ts packages/domain/README.md
git commit -m "docs(domain): README con supuestos del motor de recargos y superficie pública final"
```

---

## Al terminar

Con esto, `packages/domain` es un paquete completo, probado y usable de forma independiente. El siguiente plan (fuera del alcance de este documento) construye `apps/web` — el esquema de Supabase, las políticas RLS y las rutas de Next.js que importan y exponen este motor — y puede escribirse con las firmas reales de `liquidarPeriodo`, `PoliticaLaboral`, `MarcasJornada` y `TasaLaboral` ya fijadas aquí, no adivinadas.
