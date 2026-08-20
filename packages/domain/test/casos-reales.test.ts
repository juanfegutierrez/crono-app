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
