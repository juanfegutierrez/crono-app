import type { LiquidarPeriodoInput, TasaLaboral } from './types';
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

export function liquidarPeriodo(input: LiquidarPeriodoInput): ResultadoLiquidacionPeriodo {
  const {
    employeeId,
    mes,
    anio,
    jornadas,
    politica,
    festivos,
    utcOffsetMinutos,
    tasas = TASAS_COLOMBIA,
  } = input;
  const orgId = politica.orgId;

  const cuotaHoras = cuotaMensual(mes, anio, tasas);
  const cuotaMinutosTotal = Math.round(cuotaHoras * 60);

  const minutos = registroVacio();
  const valorPesos = registroVacio();

  const acumular = (categoria: Categoria, duracion: number, tasa: TasaLaboral) => {
    minutos[categoria] += duracion;
    valorPesos[categoria] += (duracion / 60) * politica.valorHoraOrdinaria * multiplicador(categoria, tasa);
  };

  const jornadasOrdenadas = [...jornadas].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const mesStr = String(mes).padStart(2, '0');

  // Toda jornada debe pertenecer al periodo liquidado, y una fecha no puede
  // aparecer dos veces: el umbral diario de 8h dominicales/festivas se lleva
  // por jornada, así que dos registros del mismo día recibirían cada uno su
  // propio umbral. Este modelo de datos asume una jornada por día.
  const fechasVistas = new Set<string>();
  for (const marcas of jornadasOrdenadas) {
    if (!marcas.fecha.startsWith(`${anio}-${mesStr}`)) {
      throw new Error(`La jornada del ${marcas.fecha} no pertenece al periodo ${mes}/${anio}`);
    }
    if (fechasVistas.has(marcas.fecha)) {
      throw new Error(`Fecha duplicada en las jornadas del periodo: ${marcas.fecha}`);
    }
    fechasVistas.add(marcas.fecha);
  }

  let minutosOrdinariosAcumulados = 0;

  for (const marcas of jornadasOrdenadas) {
    const tasa = obtenerTasaVigente(marcas.fecha, tasas);
    const { clasificacion, tramos } = liquidarJornada(
      marcas,
      tasa,
      festivos,
      utcOffsetMinutos,
      politica.descuentoAlmuerzo
    );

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
  const fechasConJornada = fechasVistas;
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
