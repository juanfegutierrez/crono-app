import { describe, it, expect } from 'vitest';
import { obtenerTasaVigente, TASAS_COLOMBIA } from '../src/labor-rates';

describe('obtenerTasaVigente', () => {
  it('antes de la reforma: nocturno desde 21:00, dominical 75%, semana 44h', () => {
    const tasa = obtenerTasaVigente('2025-01-15');
    expect(tasa.horaNocturnaInicio).toBe('21:00');
    expect(tasa.recargoDominicalFestivoPct).toBe(0.75);
    expect(tasa.horasSemanaLegal).toBe(44);
  });

  it('desde el 25 dic 2025: la jornada nocturna inicia a las 19:00', () => {
    const tasa = obtenerTasaVigente('2026-01-01');
    expect(tasa.horaNocturnaInicio).toBe('19:00');
  });

  it('desde el 1 jul 2026: recargo dominical/festivo al 90%', () => {
    const tasa = obtenerTasaVigente('2026-07-01');
    expect(tasa.recargoDominicalFestivoPct).toBe(0.9);
  });

  it('el 14 jul 2026 todavía es semana legal de 44 horas', () => {
    const tasa = obtenerTasaVigente('2026-07-14');
    expect(tasa.horasSemanaLegal).toBe(44);
  });

  it('desde el 15 jul 2026: semana legal de 42 horas', () => {
    const tasa = obtenerTasaVigente('2026-07-15');
    expect(tasa.horasSemanaLegal).toBe(42);
    expect(tasa.recargoDominicalFestivoPct).toBe(0.9);
  });

  it('lanza error si no hay tasa vigente para la fecha', () => {
    expect(() => obtenerTasaVigente('1999-01-01', TASAS_COLOMBIA)).toThrow();
  });
});
