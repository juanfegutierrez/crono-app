import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';

describe('listar empleados de una organización', () => {
  it('el owner ve los empleados que dio de alta en su organización', async () => {
    const owner = await crearUsuarioDePrueba();
    try {
      const cliente = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await cliente.from('organizations').insert({ id: orgId, nombre: 'Empresa con empleados' });
      await cliente.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      await cliente
        .from('employees')
        .insert({ id: randomUUID(), org_id: orgId, nombre: 'Empleada uno', email: 'uno@example.com' });
      await cliente
        .from('employees')
        .insert({ id: randomUUID(), org_id: orgId, nombre: 'Empleada dos', email: 'dos@example.com' });

      const { data, error } = await cliente
        .from('employees')
        .select('nombre, email, activo')
        .eq('org_id', orgId)
        .order('nombre');
      expect(error).toBeNull();
      expect(data).toHaveLength(2);
      expect(data?.[0]).toMatchObject({ nombre: 'Empleada dos', activo: true });
    } finally {
      await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('el owner de otra organización no ve estos empleados', async () => {
    const ownerA = await crearUsuarioDePrueba();
    const ownerB = await crearUsuarioDePrueba();
    try {
      const clienteA = await clienteComoUsuario(ownerA.email, ownerA.password);
      const orgId = randomUUID();
      await clienteA.from('organizations').insert({ id: orgId, nombre: 'Org A' });
      await clienteA.from('memberships').insert({ user_id: ownerA.id, org_id: orgId, rol: 'owner' });
      await clienteA
        .from('employees')
        .insert({ id: randomUUID(), org_id: orgId, nombre: 'Empleada de A', email: 'a@example.com' });

      const clienteB = await clienteComoUsuario(ownerB.email, ownerB.password);
      const { data, error } = await clienteB.from('employees').select('nombre').eq('org_id', orgId);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    } finally {
      await borrarUsuarioDePrueba(ownerA.id);
      await borrarUsuarioDePrueba(ownerB.id);
    }
  });
});
