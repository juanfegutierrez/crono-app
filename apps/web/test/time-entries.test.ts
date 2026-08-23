import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import {
  crearUsuarioDePrueba,
  borrarUsuarioDePrueba,
  clienteComoUsuario,
  clienteDeServicio,
} from './helpers';
import type { UsuarioDePrueba } from './helpers';

describe('listar fichajes de una organización (tabla, vía RLS)', () => {
  it('el owner ve todos los fichajes; el empleado solo los propios', async () => {
    const owner = await crearUsuarioDePrueba();
    const empleadoUsuario = await crearUsuarioDePrueba();
    const servicio = clienteDeServicio();
    try {
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa con fichajes' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });

      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada uno' });
      await servicio.from('memberships').insert({
        user_id: empleadoUsuario.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: employeeId,
      });

      const otroEmployeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: otroEmployeeId, org_id: orgId, nombre: 'Empleada dos' });

      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-01',
        ingreso: '2026-08-01T07:00:00-05:00',
        salida: '2026-08-01T16:00:00-05:00',
      });
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: otroEmployeeId,
        fecha: '2026-08-01',
        ingreso: '2026-08-01T07:00:00-05:00',
        salida: '2026-08-01T16:00:00-05:00',
      });

      const { data: comoOwner, error: errorOwner } = await clienteOwner
        .from('time_entries')
        .select('employee_id')
        .eq('org_id', orgId)
        .eq('fecha', '2026-08-01');
      expect(errorOwner).toBeNull();
      expect(comoOwner).toHaveLength(2);

      const clienteEmpleado = await clienteComoUsuario(empleadoUsuario.email, empleadoUsuario.password);
      const { data: comoEmpleado, error: errorEmpleado } = await clienteEmpleado
        .from('time_entries')
        .select('employee_id')
        .eq('org_id', orgId)
        .eq('fecha', '2026-08-01');
      expect(errorEmpleado).toBeNull();
      expect(comoEmpleado).toEqual([{ employee_id: employeeId }]);
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });
});

let cookieJar: { name: string; value: string }[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: (name: string, value: string) => {
      cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
    },
  }),
}));

const { PUT } = await import('../app/api/time-entries/route');

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

async function iniciarSesionEnCookieJar(email: string, password: string): Promise<void> {
  cookieJar = [];
  const cliente = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieJar,
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value }) => {
          cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
        });
      },
    },
  });
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`No se pudo iniciar sesión en el jar de cookies: ${error.message}`);
  }
}

function peticionCorregir(body: unknown): Request {
  return new Request('http://localhost/api/time-entries', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('PUT /api/time-entries (handler real)', () => {
  it('el owner corrige un fichaje y queda en audit_log', async () => {
    let owner: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      owner = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa a corregir' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada' });

      await iniciarSesionEnCookieJar(owner.email, owner.password);

      const respuesta = await PUT(
        peticionCorregir({
          orgId,
          employeeId,
          fecha: '2026-08-05',
          ingreso: '2026-08-05T07:00:00-05:00',
          salidaAlmuerzo: null,
          regresoAlmuerzo: null,
          salida: '2026-08-05T16:00:00-05:00',
        })
      );
      expect(respuesta.status).toBe(200);
      const fila = await respuesta.json();
      expect(fila.ingreso).toContain('2026-08-05');

      const { data: bitacora, error } = await servicio
        .from('audit_log')
        .select('entidad, entidad_id, despues, actor')
        .eq('org_id', orgId)
        .eq('entidad', 'time_entries')
        .single();
      expect(error).toBeNull();
      expect(bitacora?.actor).toBe(owner.id);
      expect(bitacora?.entidad_id).toBe(fila.id);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('un empleado (no owner ni admin) no puede corregir fichajes', async () => {
    let owner: UsuarioDePrueba | undefined;
    let empleadoUsuario: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      owner = await crearUsuarioDePrueba();
      empleadoUsuario = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada' });
      await servicio.from('memberships').insert({
        user_id: empleadoUsuario.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: employeeId,
      });

      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      const respuesta = await PUT(
        peticionCorregir({
          orgId,
          employeeId,
          fecha: '2026-08-05',
          ingreso: '2026-08-05T07:00:00-05:00',
          salidaAlmuerzo: null,
          regresoAlmuerzo: null,
          salida: '2026-08-05T16:00:00-05:00',
        })
      );
      expect(respuesta.status).toBe(403);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (empleadoUsuario) await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('un owner de Org A no puede corregir un fichaje para un empleado de Org B', async () => {
    let ownerOrgA: UsuarioDePrueba | undefined;
    let ownerOrgB: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      ownerOrgA = await crearUsuarioDePrueba();
      ownerOrgB = await crearUsuarioDePrueba();

      const clienteOwnerA = await clienteComoUsuario(ownerOrgA.email, ownerOrgA.password);
      const clienteOwnerB = await clienteComoUsuario(ownerOrgB.email, ownerOrgB.password);

      // Crear Org A y su owner
      const orgIdA = randomUUID();
      await clienteOwnerA.from('organizations').insert({ id: orgIdA, nombre: 'Organización A' });
      await clienteOwnerA.from('memberships').insert({ user_id: ownerOrgA.id, org_id: orgIdA, rol: 'owner' });

      // Crear Org B, su owner, y un empleado
      const orgIdB = randomUUID();
      await clienteOwnerB.from('organizations').insert({ id: orgIdB, nombre: 'Organización B' });
      await clienteOwnerB.from('memberships').insert({ user_id: ownerOrgB.id, org_id: orgIdB, rol: 'owner' });
      const employeeIdB = randomUUID();
      await clienteOwnerB.from('employees').insert({ id: employeeIdB, org_id: orgIdB, nombre: 'Empleada de B' });

      // El owner de A intenta corregir un fichaje para el empleado de B, utilizando orgId de A
      await iniciarSesionEnCookieJar(ownerOrgA.email, ownerOrgA.password);

      const respuesta = await PUT(
        peticionCorregir({
          orgId: orgIdA,
          employeeId: employeeIdB,
          fecha: '2026-08-10',
          ingreso: '2026-08-10T07:00:00-05:00',
          salidaAlmuerzo: null,
          regresoAlmuerzo: null,
          salida: '2026-08-10T16:00:00-05:00',
        })
      );
      expect(respuesta.status).toBe(400);

      // Verificar que no se creó ninguna fila de time_entries
      const { data: filas } = await servicio
        .from('time_entries')
        .select('id')
        .eq('employee_id', employeeIdB)
        .eq('fecha', '2026-08-10');
      expect(filas).toHaveLength(0);
    } finally {
      if (ownerOrgA) await borrarUsuarioDePrueba(ownerOrgA.id);
      if (ownerOrgB) await borrarUsuarioDePrueba(ownerOrgB.id);
    }
  });
});
