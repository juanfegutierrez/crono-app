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

  it('con descuentoAlmuerzo=false no se descuenta el almuerzo aunque esté marcado', () => {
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
      OFFSET_COLOMBIA,
      false
    );
    const totalMinutos = resultado.tramos.reduce((acc, t) => acc + duracionMinutos(t), 0);
    expect(totalMinutos).toBe(9 * 60); // 07:00 -> 16:00 completo, con el almuerzo dentro
  });

  it('rechaza una marca de tiempo que no se puede parsear', () => {
    const tasa = obtenerTasaVigente('2026-06-15');
    expect(() =>
      liquidarJornada(
        {
          fecha: '2026-06-15',
          ingreso: 'ayer por la mañana',
          salidaAlmuerzo: null,
          regresoAlmuerzo: null,
          salida: '2026-06-15T16:00:00-05:00',
        },
        tasa,
        FESTIVOS_COLOMBIA_2026,
        OFFSET_COLOMBIA
      )
    ).toThrow(/Marca de tiempo inválida/);
  });

  it('rechaza marcas de almuerzo invertidas (regreso antes de la salida)', () => {
    // La suma de los dos intervalos (07-13 = 6h, 12-16 = 4h) da 10h y pasaría
    // el chequeo de duración total, pero el segundo tramo es inconsistente.
    const tasa = obtenerTasaVigente('2026-06-15');
    expect(() =>
      liquidarJornada(
        {
          fecha: '2026-06-15',
          ingreso: '2026-06-15T07:00:00-05:00',
          salidaAlmuerzo: '2026-06-15T13:00:00-05:00',
          regresoAlmuerzo: '2026-06-15T12:00:00-05:00',
          salida: '2026-06-15T16:00:00-05:00',
        },
        tasa,
        FESTIVOS_COLOMBIA_2026,
        OFFSET_COLOMBIA
      )
    ).toThrow(/Marcas fuera de orden/);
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
