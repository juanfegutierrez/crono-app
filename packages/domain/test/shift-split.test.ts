import { describe, it, expect } from 'vitest';
import { partirEnBandas, duracionMinutos } from '../src/shift-split';

const OFFSET_COLOMBIA = -300; // UTC-5

describe('partirEnBandas', () => {
  it('un turno diurno completo (07:00-15:00) no cruza a nocturno', () => {
    const tramos = partirEnBandas(
      new Date('2026-06-15T07:00:00-05:00'),
      new Date('2026-06-15T15:00:00-05:00'),
      '19:00',
      '06:00',
      '2026-06-15',
      OFFSET_COLOMBIA
    );
    expect(tramos).toHaveLength(1);
    expect(tramos[0].banda).toBe('diurno');
    expect(duracionMinutos(tramos[0])).toBe(480);
  });

  it('un turno que cruza la frontera 19:00 se parte en dos tramos', () => {
    const tramos = partirEnBandas(
      new Date('2026-06-15T17:00:00-05:00'),
      new Date('2026-06-15T21:00:00-05:00'),
      '19:00',
      '06:00',
      '2026-06-15',
      OFFSET_COLOMBIA
    );
    expect(tramos).toHaveLength(2);
    expect(tramos[0].banda).toBe('diurno');
    expect(duracionMinutos(tramos[0])).toBe(120); // 17:00-19:00
    expect(tramos[1].banda).toBe('nocturno');
    expect(duracionMinutos(tramos[1])).toBe(120); // 19:00-21:00
  });

  it('un turno nocturno que cruza la medianoche queda entero en la banda nocturna', () => {
    const tramos = partirEnBandas(
      new Date('2026-06-15T22:00:00-05:00'),
      new Date('2026-06-16T06:00:00-05:00'),
      '19:00',
      '06:00',
      '2026-06-15',
      OFFSET_COLOMBIA
    );
    expect(tramos).toHaveLength(1);
    expect(tramos[0].banda).toBe('nocturno');
    expect(duracionMinutos(tramos[0])).toBe(480);
  });

  it('un turno que empieza de noche y termina de día se parte en dos tramos', () => {
    const tramos = partirEnBandas(
      new Date('2026-06-15T20:00:00-05:00'),
      new Date('2026-06-16T08:00:00-05:00'),
      '19:00',
      '06:00',
      '2026-06-15',
      OFFSET_COLOMBIA
    );
    expect(tramos).toHaveLength(2);
    expect(tramos[0].banda).toBe('nocturno');
    expect(duracionMinutos(tramos[0])).toBe(600); // 20:00 -> 06:00 = 10h
    expect(tramos[1].banda).toBe('diurno');
    expect(duracionMinutos(tramos[1])).toBe(120); // 06:00 -> 08:00
  });
});
