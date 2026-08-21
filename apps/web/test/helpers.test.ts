import { describe, it, expect } from 'vitest';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';

describe('arnés de pruebas de integración', () => {
  it('crea un usuario real, inicia sesión como él y lo borra al final', async () => {
    const usuario = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(usuario.email, usuario.password);
      const { data, error } = await cliente.auth.getUser();
      expect(error).toBeNull();
      expect(data.user?.id).toBe(usuario.id);
    } finally {
      await borrarUsuarioDePrueba(usuario.id);
    }
  });
});
