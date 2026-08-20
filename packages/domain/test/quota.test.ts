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

  it('rechaza un mes fuera del rango 1-12', () => {
    expect(() => cuotaMensual(13, 2026)).toThrow(/Mes inválido/);
    expect(() => cuotaMensual(0, 2026)).toThrow(/Mes inválido/);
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
