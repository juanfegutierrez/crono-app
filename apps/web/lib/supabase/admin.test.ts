import { describe, it, expect } from 'vitest';
import { crearClienteAdmin } from './admin';

describe('crearClienteAdmin', () => {
  it('crea un cliente de Supabase con privilegios de servicio', () => {
    const cliente = crearClienteAdmin();
    expect(cliente).toBeDefined();
    expect(typeof cliente.auth.admin.inviteUserByEmail).toBe('function');
  });
});
