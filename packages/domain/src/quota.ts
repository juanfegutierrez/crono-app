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
  if (mes < 1 || mes > 12) {
    throw new Error(`Mes inválido: ${mes} (debe estar entre 1 y 12)`);
  }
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
