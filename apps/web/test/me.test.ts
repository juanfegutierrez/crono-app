import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';

describe('consultar las organizaciones del usuario autenticado', () => {
  it('devuelve la membresía recién creada, con el nombre de la organización', async () => {
    const usuario = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(usuario.email, usuario.password);
      const orgId = randomUUID();
      await cliente.from('organizations').insert({ id: orgId, nombre: 'Mi empresa' });
      await cliente.from('memberships').insert({ user_id: usuario.id, org_id: orgId, rol: 'owner' });

      const { data, error } = await cliente
        .from('memberships')
        .select('org_id, rol, organizations(nombre)')
        .eq('user_id', usuario.id);

      expect(error).toBeNull();
      expect(data).toHaveLength(1);
      expect(data?.[0]).toMatchObject({ org_id: orgId, rol: 'owner' });
      expect((data?.[0] as any).organizations?.nombre).toBe('Mi empresa');
    } finally {
      await borrarUsuarioDePrueba(usuario.id);
    }
  });

  it('un usuario sin organizaciones recibe una lista vacía, no un error', async () => {
    const usuario = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(usuario.email, usuario.password);
      const { data, error } = await cliente
        .from('memberships')
        .select('org_id, rol, organizations(nombre)')
        .eq('user_id', usuario.id);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    } finally {
      await borrarUsuarioDePrueba(usuario.id);
    }
  });
});
