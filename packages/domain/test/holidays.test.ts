import { describe, it, expect } from 'vitest';
import { esFestivo, FESTIVOS_COLOMBIA_2026 } from '../src/holidays';

describe('esFestivo', () => {
  it('reconoce el 20 de julio de 2026 como festivo', () => {
    expect(esFestivo('2026-07-20', FESTIVOS_COLOMBIA_2026)).toBe(true);
  });

  it('reconoce el 13 de julio de 2026 (Virgen de Chiquinquirá, nuevo festivo 2026)', () => {
    expect(esFestivo('2026-07-13', FESTIVOS_COLOMBIA_2026)).toBe(true);
  });

  it('un martes cualquiera no es festivo', () => {
    expect(esFestivo('2026-03-10', FESTIVOS_COLOMBIA_2026)).toBe(false);
  });
});
