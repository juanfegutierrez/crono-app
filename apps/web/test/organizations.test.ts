import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  crearUsuarioDePrueba,
  borrarUsuarioDePrueba,
  clienteComoUsuario,
  type UsuarioDePrueba,
} from './helpers';

describe('crear organización y convertirse en su owner', () => {
  it('un usuario recién registrado crea su organización y su membresía de owner', async () => {
    const usuario = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(usuario.email, usuario.password);
      const orgId = randomUUID();

      const { error: orgError } = await cliente
        .from('organizations')
        .insert({ id: orgId, nombre: 'Empresa de prueba' });
      expect(orgError).toBeNull();

      const { error: membershipError } = await cliente
        .from('memberships')
        .insert({ user_id: usuario.id, org_id: orgId, rol: 'owner' });
      expect(membershipError).toBeNull();

      const { data: membresia, error: selectError } = await cliente
        .from('memberships')
        .select('rol')
        .eq('org_id', orgId)
        .single();
      expect(selectError).toBeNull();
      expect(membresia?.rol).toBe('owner');
    } finally {
      await borrarUsuarioDePrueba(usuario.id);
    }
  });

  it('un usuario no puede crear una membresía de owner en una organización ajena ya establecida', async () => {
    // Ambos usuarios se crean dentro del `try` para que, si la segunda
    // creación falla, el `finally` alcance a limpiar el primero.
    let fundador: UsuarioDePrueba | undefined;
    let intruso: UsuarioDePrueba | undefined;
    try {
      fundador = await crearUsuarioDePrueba();
      intruso = await crearUsuarioDePrueba();

      const clienteFundador = await clienteComoUsuario(fundador.email, fundador.password);
      const orgId = randomUUID();
      await clienteFundador.from('organizations').insert({ id: orgId, nombre: 'Empresa ajena' });
      await clienteFundador
        .from('memberships')
        .insert({ user_id: fundador.id, org_id: orgId, rol: 'owner' });

      const clienteIntruso = await clienteComoUsuario(intruso.email, intruso.password);
      const { error } = await clienteIntruso
        .from('memberships')
        .insert({ user_id: intruso.id, org_id: orgId, rol: 'owner' });
      expect(error).not.toBeNull();
    } finally {
      if (fundador) await borrarUsuarioDePrueba(fundador.id);
      if (intruso) await borrarUsuarioDePrueba(intruso.id);
    }
  });
});
