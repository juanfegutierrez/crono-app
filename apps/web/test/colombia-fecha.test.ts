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
