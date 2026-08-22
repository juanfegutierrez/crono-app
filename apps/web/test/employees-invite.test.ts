import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';
import type { UsuarioDePrueba } from './helpers';

describe('invitar empleado y vincular su membresía', () => {
  it('un owner puede dar de alta un empleado y vincular la cuenta de un usuario existente como su membresía', async () => {
    let owner: UsuarioDePrueba | undefined;
    let invitado: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      invitado = await crearUsuarioDePrueba();

      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa con empleados' });
      await clienteOwner
        .from('memberships')
        .insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });

      const employeeId = randomUUID();
      const { error: employeeError } = await clienteOwner
        .from('employees')
        .insert({ id: employeeId, org_id: orgId, nombre: 'Empleada de prueba', email: invitado.email });
      expect(employeeError).toBeNull();

      const { error: membershipError } = await clienteOwner.from('memberships').insert({
        user_id: invitado.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: employeeId,
      });
      expect(membershipError).toBeNull();

      const { data: fila, error: selectError } = await clienteOwner
        .from('memberships')
        .select('rol, employee_id')
        .eq('user_id', invitado.id)
        .eq('org_id', orgId)
        .single();
      expect(selectError).toBeNull();
      expect(fila).toMatchObject({ rol: 'empleado', employee_id: employeeId });
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (invitado) await borrarUsuarioDePrueba(invitado.id);
    }
  });

  it('un empleado (no owner ni admin) no puede dar de alta a otro empleado', async () => {
    let owner: UsuarioDePrueba | undefined;
    let empleado: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      empleado = await crearUsuarioDePrueba();

      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });

      const empleadoId = randomUUID();
      await clienteOwner
        .from('employees')
        .insert({ id: empleadoId, org_id: orgId, nombre: 'Empleado existente' });
      await clienteOwner.from('memberships').insert({
        user_id: empleado.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: empleadoId,
      });

      const clienteEmpleado = await clienteComoUsuario(empleado.email, empleado.password);
      const { error } = await clienteEmpleado
        .from('employees')
        .insert({ id: randomUUID(), org_id: orgId, nombre: 'Otro empleado' });
      expect(error).not.toBeNull();
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (empleado) await borrarUsuarioDePrueba(empleado.id);
    }
  });
});
