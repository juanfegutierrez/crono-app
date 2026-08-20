import type { Festivo } from './holidays';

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

/**
 * Entrada de `liquidarPeriodo`. El `orgId` del resultado sale de
 * `politica.orgId` — no se pasa aparte, para que no puedan discrepar.
 */
export interface LiquidarPeriodoInput {
  employeeId: string;
  mes: number;
  anio: number;
  jornadas: MarcasJornada[];
  politica: PoliticaLaboral;
  festivos: Festivo[];
  utcOffsetMinutos: number;
  tasas?: TasaLaboral[];
}
