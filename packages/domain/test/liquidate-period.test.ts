import { describe, it, expect } from 'vitest';
import { liquidarPeriodo } from '../src/liquidate-period';
import { FESTIVOS_COLOMBIA_2026, type Festivo } from '../src/holidays';
import type { MarcasJornada, PoliticaLaboral, TasaLaboral } from '../src/types';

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
    const ordinariaNocturna = liquidarPeriodo({
      employeeId: 'emp-1',
      mes: 6,
      anio: 2026,
      jornadas: [jornada('2026-06-15', '2026-06-15T20:00:00-05:00', '2026-06-15T21:00:00-05:00')],
      politica: politicaBase,
      festivos: [],
      utcOffsetMinutos: OFFSET_COLOMBIA,
    });
    expect(ordinariaNocturna.valorPesos.ordinarioNocturno).toBeCloseTo(13500, 2);

    // extra dominical nocturna: domingo, 9 horas de noche (8h dentro del
    // umbral + 1h de exceso), pero aquí forzamos solo la hora 9 aislando
    // con una política de umbral ya consumido por una jornada previa el
    // mismo domingo.
    const domingoLargo = liquidarPeriodo({
      employeeId: 'emp-1',
      mes: 8,
      anio: 2026,
      // 12h: 1h diurno + 11h nocturno
      jornadas: [jornada('2026-08-02', '2026-08-02T18:00:00-05:00', '2026-08-03T06:00:00-05:00')],
      politica: politicaBase,
      festivos: [],
      utcOffsetMinutos: OFFSET_COLOMBIA,
    });
    // 1h diurno (dentro del umbral de 8h) + 7h nocturno (dentro del umbral) + 4h nocturno (excedente)
    expect(domingoLargo.minutos.dominicalFestivoDiurno).toBe(60);
    expect(domingoLargo.minutos.dominicalFestivoNocturno).toBe(420);
    expect(domingoLargo.minutos.extraDominicalNocturna).toBe(240);
    expect(domingoLargo.valorPesos.extraDominicalNocturna).toBeCloseTo((240 / 60) * 10000 * 2.65, 2);
  });
});

describe('liquidarPeriodo — jornada en domingo', () => {
  it('8 horas diurnas en domingo quedan enteras como recargo dominical, sin extra', () => {
    const resultado = liquidarPeriodo({
      employeeId: 'emp-1',
      mes: 8,
      anio: 2026,
      jornadas: [jornada('2026-08-02', '2026-08-02T08:00:00-05:00', '2026-08-02T16:00:00-05:00')],
      politica: politicaBase,
      festivos: [],
      utcOffsetMinutos: OFFSET_COLOMBIA,
    });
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
    const resultado = liquidarPeriodo({
      employeeId: 'emp-1',
      mes: 8,
      anio: 2026,
      // 3h nocturno
      jornadas: [jornada('2026-08-02', '2026-08-02T20:00:00-05:00', '2026-08-02T23:00:00-05:00')],
      politica: politicaBase,
      festivos: [festivoDeDomingo],
      utcOffsetMinutos: OFFSET_COLOMBIA,
    });
    expect(resultado.minutos.dominicalFestivoNocturno).toBe(180);
  });
});

describe('liquidarPeriodo — festivo no trabajado', () => {
  it('un festivo sin jornada registrada se acredita igual, como ordinario', () => {
    const resultado = liquidarPeriodo({
      employeeId: 'emp-1',
      mes: 7,
      anio: 2026,
      jornadas: [], // ningún registro en julio
      politica: politicaBase,
      festivos: FESTIVOS_COLOMBIA_2026, // incluye el 13 y el 20 de julio de 2026
      utcOffsetMinutos: OFFSET_COLOMBIA,
    });
    // 7.33h (13 jul, tasa de 44h/semana) + 7.00h (20 jul, tasa de 42h/semana) = 14.33h = 859.8 min
    expect(resultado.minutos.ordinarioDiurno).toBeCloseTo(7.33 * 60 + 7 * 60, 1);
  });
});

describe('liquidarPeriodo — validación de entrada', () => {
  it('rechaza una jornada que no pertenece al mes liquidado', () => {
    expect(() =>
      liquidarPeriodo({
        employeeId: 'emp-1',
        mes: 8,
        anio: 2026,
        jornadas: [jornada('2026-09-01', '2026-09-01T07:00:00-05:00', '2026-09-01T15:00:00-05:00')],
        politica: politicaBase,
        festivos: [],
        utcOffsetMinutos: OFFSET_COLOMBIA,
      })
    ).toThrow(/no pertenece al periodo 8\/2026/);
  });

  it('rechaza dos jornadas con la misma fecha', () => {
    expect(() =>
      liquidarPeriodo({
        employeeId: 'emp-1',
        mes: 8,
        anio: 2026,
        jornadas: [
          jornada('2026-08-03', '2026-08-03T07:00:00-05:00', '2026-08-03T12:00:00-05:00'),
          jornada('2026-08-03', '2026-08-03T13:00:00-05:00', '2026-08-03T17:00:00-05:00'),
        ],
        politica: politicaBase,
        festivos: [],
        utcOffsetMinutos: OFFSET_COLOMBIA,
      })
    ).toThrow(/Fecha duplicada/);
  });

  it('rechaza un mes fuera de rango', () => {
    expect(() =>
      liquidarPeriodo({
        employeeId: 'emp-1',
        mes: 13,
        anio: 2026,
        jornadas: [],
        politica: politicaBase,
        festivos: [],
        utcOffsetMinutos: OFFSET_COLOMBIA,
      })
    ).toThrow(/Mes inválido/);
  });
});

describe('liquidarPeriodo — hora extra por exceso de cuota en día ordinario', () => {
  // Con las tasas reales de agosto 2026 la cuota es de 168h: ninguna jornada
  // suelta la supera. Para ejercitar el camino de hora extra ordinaria se
  // inyecta una tabla de tasas sintética con semana legal de 1h → cuota
  // mensual de 4h (1h × 4 semanas), y se compara contra un turno de 10h.
  const tasaCuotaDiminuta: TasaLaboral = {
    pais: 'CO',
    vigenteDesde: '2000-01-01',
    vigenteHasta: null,
    horaNocturnaInicio: '19:00',
    horaNocturnaFin: '06:00',
    recargoNocturnoPct: 0.35,
    extraDiurnaPct: 0.25,
    extraNocturnaPct: 0.75,
    recargoDominicalFestivoPct: 0.9,
    extraDominicalDiurnaPct: 1.15,
    extraDominicalNocturnaPct: 1.65,
    recargoNocturnoDominicalPct: 1.25,
    horasSemanaLegal: 1,
  };
  const tasasSinteticas: TasaLaboral[] = [tasaCuotaDiminuta];

  it('el exceso sobre la cuota en un turno diurno se paga como extraDiurna', () => {
    const resultado = liquidarPeriodo({
      employeeId: 'emp-1',
      mes: 8,
      anio: 2026,
      // lunes ordinario, 10h diurnas seguidas
      jornadas: [jornada('2026-08-03', '2026-08-03T07:00:00-05:00', '2026-08-03T17:00:00-05:00')],
      politica: politicaBase,
      festivos: [],
      utcOffsetMinutos: OFFSET_COLOMBIA,
      tasas: tasasSinteticas,
    });
    expect(resultado.cuotaHoras).toBe(4); // 1h/semana × 4 semanas
    expect(resultado.minutos.ordinarioDiurno).toBe(240); // la cuota completa
    expect(resultado.minutos.extraDiurna).toBe(600 - 240); // el resto del turno
    // extra diurna: 6h × 10000 × (1 + 0.25)
    expect(resultado.valorPesos.extraDiurna).toBeCloseTo(6 * 10000 * 1.25, 2);
    expect(resultado.valorPesos.ordinarioDiurno).toBeCloseTo(4 * 10000, 2);
  });

  it('el exceso sobre la cuota en un turno nocturno se paga como extraNocturna', () => {
    const resultado = liquidarPeriodo({
      employeeId: 'emp-1',
      mes: 8,
      anio: 2026,
      // lunes ordinario, 20:00 → 06:00: 10h enteras dentro de la banda nocturna
      jornadas: [jornada('2026-08-03', '2026-08-03T20:00:00-05:00', '2026-08-04T06:00:00-05:00')],
      politica: politicaBase,
      festivos: [],
      utcOffsetMinutos: OFFSET_COLOMBIA,
      tasas: tasasSinteticas,
    });
    expect(resultado.cuotaHoras).toBe(4);
    expect(resultado.minutos.ordinarioNocturno).toBe(240);
    expect(resultado.minutos.extraNocturna).toBe(600 - 240);
    expect(resultado.minutos.extraDiurna).toBe(0);
    // extra nocturna: 6h × 10000 × (1 + 0.75)
    expect(resultado.valorPesos.extraNocturna).toBeCloseTo(6 * 10000 * 1.75, 2);
    // ordinaria nocturna: 4h × 10000 × (1 + 0.35)
    expect(resultado.valorPesos.ordinarioNocturno).toBeCloseTo(4 * 10000 * 1.35, 2);
  });

  it('con las tasas reales de agosto 2026, un turno de 10h no alcanza a exceder la cuota de 168h', () => {
    const resultado = liquidarPeriodo({
      employeeId: 'emp-1',
      mes: 8,
      anio: 2026,
      // 10h diurnas
      jornadas: [jornada('2026-08-03', '2026-08-03T07:00:00-05:00', '2026-08-03T17:00:00-05:00')],
      politica: politicaBase,
      festivos: [],
      utcOffsetMinutos: OFFSET_COLOMBIA,
    });
    expect(resultado.minutos.ordinarioDiurno).toBe(600);
    expect(resultado.minutos.extraDiurna).toBe(0);
    expect(resultado.cuotaHoras).toBe(168);
  });
});
