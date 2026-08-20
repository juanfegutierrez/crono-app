import { describe, it, expect } from 'vitest';
import { liquidarPeriodo, cuotaMensual, TASAS_COLOMBIA } from '../src/index';

describe('paquete domain — superficie pública', () => {
  it('expone las funciones principales', () => {
    expect(typeof liquidarPeriodo).toBe('function');
    expect(typeof cuotaMensual).toBe('function');
    expect(TASAS_COLOMBIA.length).toBeGreaterThan(0);
  });
});
