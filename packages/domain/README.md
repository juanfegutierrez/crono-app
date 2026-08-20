# @crono/domain

Motor de liquidación de jornada laboral de Crono. Paquete TypeScript puro,
sin dependencias de Next.js ni Supabase — se importa directamente desde
cualquier proyecto con TypeScript/Next.js/ts-node; consumirlo desde JS puro
requiere compilarlo primero (no hay build configurado todavía).

## Scripts

- `pnpm --filter @crono/domain test` — corre la suite de Vitest.
- `pnpm --filter @crono/domain typecheck` — `tsc --noEmit` sobre `src` y `test`.

(Ambos también desde la raíz: `pnpm test` y `pnpm typecheck`.)

## Uso

```ts
import { liquidarPeriodo, TASAS_COLOMBIA, FESTIVOS_COLOMBIA_2026 } from '@crono/domain';

const resultado = liquidarPeriodo({
  employeeId,
  mes,
  anio,
  jornadas: jornadasDelMes, // MarcasJornada[]
  politica: politicaLaboral, // PoliticaLaboral — su orgId es el del resultado
  festivos: festivosDelPais, // Festivo[]
  utcOffsetMinutos: -300, // -300 para Colombia
  // tasas: TASAS_COLOMBIA (opcional, es el valor por defecto)
});
```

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
- **Una jornada por día.** `liquidarPeriodo` rechaza fechas duplicadas en
  `jornadas`, porque el umbral diario de 8h dominicales/festivas se lleva
  por jornada: dos registros del mismo domingo recibirían cada uno su propio
  umbral. Fusionar varias entradas de un mismo día es semántica que este
  modelo de datos no define todavía.
- **Crédito de festivo no trabajado y la cuota:** el crédito de un festivo no
  trabajado se suma directamente a `ordinarioDiurno` sin pasar por el
  acumulador cronológico que decide qué minutos son "dentro de cuota" vs
  "hora extra". Es una decisión deliberada — un crédito administrativo no es
  tiempo trabajado en el sentido de horas extra — pero significa que
  `ordinarioDiurno` puede superar `cuotaHoras*60` sin que nada aparezca en
  `extraDiurna` cuando la única fuente del exceso es un festivo acreditado,
  no una jornada trabajada.
- **`pais` en `TasaLaboral`/`Festivo` no se usa para filtrar todavía:**
  `obtenerTasaVigente` y `esFestivo` no filtran por país — hoy es inofensivo
  porque `TASAS_COLOMBIA` y `FESTIVOS_COLOMBIA_2026` solo contienen filas de
  Colombia, pero si un futuro backend construye una tabla multi-país y la
  pasa sin filtrar antes, el resultado sería incorrecto sin ningún error.
  Filtrar por país es trabajo del siguiente plan (el alcance geográfico
  multi-país sigue siendo una decisión pendiente del spec, no de este
  paquete).
