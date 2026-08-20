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
