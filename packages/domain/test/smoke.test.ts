import { describe, it, expect } from 'vitest';
import { version } from '../src/index';

describe('paquete domain', () => {
  it('expone una versión inicial', () => {
    expect(version).toBe('0.1.0');
  });
});
