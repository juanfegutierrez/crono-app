import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteDeServicio } from './helpers';
import type { UsuarioDePrueba } from './helpers';

let cookieJar: { name: string; value: string }[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: (name: string, value: string) => {
      cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
    },
  }),
}));

const { POST } = await import('../app/api/time-entries/marcar/route');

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

function peticionMarcar(body: unknown): Request {
  return new Request('http://localhost/api/time-entries/marcar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function crearOrgConEmpleado() {
  const servicio = clienteDeServicio();
  const owner = await crearUsuarioDePrueba();
  const empleadoUsuario = await crearUsuarioDePrueba();
  const orgId = randomUUID();
  await servicio.from('organizations').insert({ id: orgId, nombre: 'Empresa de fichaje' });
  await servicio.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
  const employeeId = randomUUID();
  await servicio.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada de prueba' });
  await servicio.from('memberships').insert({
    user_id: empleadoUsuario.id,
    org_id: orgId,
    rol: 'empleado',
    employee_id: employeeId,
  });
  return { owner, empleadoUsuario, orgId, employeeId };
}

describe('POST /api/time-entries/marcar', () => {
  it('un empleado marca ingreso, salida a almuerzo, regreso, y salida en orden', async () => {
    const { owner, empleadoUsuario, orgId, employeeId } = await crearOrgConEmpleado();
    try {
      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      const respuestaIngreso = await POST(peticionMarcar({ orgId, tipo: 'ingreso' }));
      expect(respuestaIngreso.status).toBe(200);
      const filaIngreso = await respuestaIngreso.json();
      expect(filaIngreso.ingreso).not.toBeNull();
      expect(filaIngreso.employee_id).toBe(employeeId);

      const respuestaSalidaAlmuerzo = await POST(peticionMarcar({ orgId, tipo: 'salida_almuerzo' }));
      expect(respuestaSalidaAlmuerzo.status).toBe(200);

      const respuestaRegreso = await POST(peticionMarcar({ orgId, tipo: 'regreso_almuerzo' }));
      expect(respuestaRegreso.status).toBe(200);

      const respuestaSalida = await POST(peticionMarcar({ orgId, tipo: 'salida' }));
      expect(respuestaSalida.status).toBe(200);
      const filaFinal = await respuestaSalida.json();
      expect(filaFinal.salida).not.toBeNull();
      expect(filaFinal.salida_almuerzo).not.toBeNull();
      expect(filaFinal.regreso_almuerzo).not.toBeNull();
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('rechaza marcar salida antes de marcar ingreso', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      const respuesta = await POST(peticionMarcar({ orgId, tipo: 'salida' }));
      expect(respuesta.status).toBe(400);
      const datos = await respuesta.json();
      expect(datos.error).toContain('ingreso');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('rechaza marcar el mismo campo dos veces', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      await POST(peticionMarcar({ orgId, tipo: 'ingreso' }));
      const segundaVez = await POST(peticionMarcar({ orgId, tipo: 'ingreso' }));
      expect(segundaVez.status).toBe(400);
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('rechaza marcar salida si el almuerzo quedó a medias', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      await POST(peticionMarcar({ orgId, tipo: 'ingreso' }));
      await POST(peticionMarcar({ orgId, tipo: 'salida_almuerzo' }));
      const respuesta = await POST(peticionMarcar({ orgId, tipo: 'salida' }));
      expect(respuesta.status).toBe(400);
      const datos = await respuesta.json();
      expect(datos.error).toContain('regreso');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });
});
