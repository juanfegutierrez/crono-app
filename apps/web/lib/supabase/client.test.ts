import { describe, it, expect } from 'vitest';
import { crearClienteNavegador } from './client';

describe('crearClienteNavegador', () => {
  it('crea un cliente de Supabase usando las variables NEXT_PUBLIC_*', () => {
    const cliente = crearClienteNavegador();
    expect(cliente).toBeDefined();
    expect(typeof cliente.auth.signInWithPassword).toBe('function');
  });
});
