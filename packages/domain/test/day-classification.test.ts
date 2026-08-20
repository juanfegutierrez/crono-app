import { describe, it, expect } from 'vitest';
import { clasificarDia, esDiaDominicalOFestivo } from '../src/day-classification';
import { FESTIVOS_COLOMBIA_2026, type Festivo } from '../src/holidays';

describe('clasificarDia', () => {
  it('un lunes que no es festivo es un día ordinario', () => {
    // 2026-08-03 es lunes (verificado: 2026-08-02 es domingo)
    const c = clasificarDia('2026-08-03', FESTIVOS_COLOMBIA_2026);
    expect(c.esDominical).toBe(false);
    expect(c.esFestivo).toBe(false);
    expect(esDiaDominicalOFestivo(c)).toBe(false);
  });

  it('reconoce un domingo', () => {
    const c = clasificarDia('2026-08-02', FESTIVOS_COLOMBIA_2026);
    expect(c.esDominical).toBe(true);
    expect(esDiaDominicalOFestivo(c)).toBe(true);
  });

  it('reconoce un festivo entre semana', () => {
    const c = clasificarDia('2026-07-20', FESTIVOS_COLOMBIA_2026);
    expect(c.esDominical).toBe(false);
    expect(c.esFestivo).toBe(true);
    expect(esDiaDominicalOFestivo(c)).toBe(true);
  });

  it('un festivo que además cae domingo marca ambas banderas', () => {
    const festivoDeDomingo: Festivo = {
      pais: 'CO',
      fecha: '2026-08-02',
      nombre: 'Festivo de prueba (cae domingo)',
    };
    const c = clasificarDia('2026-08-02', [festivoDeDomingo]);
    expect(c.esDominical).toBe(true);
    expect(c.esFestivo).toBe(true);
  });
});
