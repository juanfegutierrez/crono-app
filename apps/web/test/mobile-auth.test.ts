import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario, clienteDeServicio } from './helpers';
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

const { GET: obtenerMe } = await import('../app/api/me/route');
const { GET: listarFichajes } = await import('../app/api/time-entries/route');
const { POST: marcar } = await import('../app/api/time-entries/marcar/route');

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

async function crearOrgConEmpleado() {
  const servicio = clienteDeServicio();
  const owner = await crearUsuarioDePrueba();
  const empleadoUsuario = await crearUsuarioDePrueba();
  const orgId = randomUUID();
  await servicio.from('organizations').insert({ id: orgId, nombre: 'Empresa con auth móvil' });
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

async function tokenDe(usuario: UsuarioDePrueba): Promise<string> {
  const cliente = await clienteComoUsuario(usuario.email, usuario.password);
  const { data, error } = await cliente.auth.getSession();
  if (error || !data.session) {
    throw new Error(`No se pudo obtener el token de prueba: ${error?.message}`);
  }
  return data.session.access_token;
}

function peticionConBearer(url: string, token: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return new Request(url, { ...init, headers });
}

describe('Autenticación móvil (Bearer token)', () => {
  it('GET /api/me responde con las membresías correctas usando un Bearer token', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      const token = await tokenDe(empleadoUsuario);
      const respuesta = await obtenerMe(peticionConBearer('http://localhost/api/me', token));
      expect(respuesta.status).toBe(200);
      const datos = await respuesta.json();
      expect(datos.memberships).toHaveLength(1);
      expect(datos.memberships[0].org_id).toBe(orgId);
      expect(datos.memberships[0].rol).toBe('empleado');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('GET /api/time-entries lista los fichajes del mes usando un Bearer token', async () => {
    const { owner, empleadoUsuario, orgId, employeeId } = await crearOrgConEmpleado();
    try {
      const servicio = clienteDeServicio();
      await servicio.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-10',
        ingreso: '2026-08-10T07:00:00-05:00',
      });

      const token = await tokenDe(empleadoUsuario);
      const respuesta = await listarFichajes(
        peticionConBearer(`http://localhost/api/time-entries?orgId=${orgId}&mes=8&anio=2026`, token)
      );
      expect(respuesta.status).toBe(200);
      const datos = await respuesta.json();
      expect(datos.entries).toHaveLength(1);
      expect(datos.entries[0].fecha).toBe('2026-08-10');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('POST /api/time-entries/marcar marca la jornada usando un Bearer token', async () => {
    const { owner, empleadoUsuario, orgId, employeeId } = await crearOrgConEmpleado();
    try {
      const token = await tokenDe(empleadoUsuario);
      const respuesta = await marcar(
        peticionConBearer('http://localhost/api/time-entries/marcar', token, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ orgId, tipo: 'ingreso' }),
        })
      );
      expect(respuesta.status).toBe(200);
      const fila = await respuesta.json();
      expect(fila.employee_id).toBe(employeeId);
      expect(fila.ingreso).not.toBeNull();
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('un Bearer token inválido recibe 401 en las 3 rutas', async () => {
    const respuestaMe = await obtenerMe(peticionConBearer('http://localhost/api/me', 'token-invalido'));
    expect(respuestaMe.status).toBe(401);

    const respuestaListar = await listarFichajes(
      peticionConBearer('http://localhost/api/time-entries?orgId=x&mes=8&anio=2026', 'token-invalido')
    );
    expect(respuestaListar.status).toBe(401);

    const respuestaMarcar = await marcar(
      peticionConBearer('http://localhost/api/time-entries/marcar', 'token-invalido', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orgId: 'x', tipo: 'ingreso' }),
      })
    );
    expect(respuestaMarcar.status).toBe(401);
  });

  it('GET /api/me sigue funcionando con la sesión de cookies (sin Bearer token)', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);
      const respuesta = await obtenerMe(new Request('http://localhost/api/me'));
      expect(respuesta.status).toBe(200);
      const datos = await respuesta.json();
      expect(datos.memberships).toHaveLength(1);
      expect(datos.memberships[0].org_id).toBe(orgId);
      expect(datos.memberships[0].rol).toBe('empleado');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('GET /api/time-entries sigue funcionando con la sesión de cookies (sin Bearer token)', async () => {
    const { owner, empleadoUsuario, orgId, employeeId } = await crearOrgConEmpleado();
    try {
      const servicio = clienteDeServicio();
      await servicio.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-11',
        ingreso: '2026-08-11T07:00:00-05:00',
      });

      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);
      const respuesta = await listarFichajes(
        new Request(`http://localhost/api/time-entries?orgId=${orgId}&mes=8&anio=2026`)
      );
      expect(respuesta.status).toBe(200);
      const datos = await respuesta.json();
      expect(datos.entries).toHaveLength(1);
      expect(datos.entries[0].fecha).toBe('2026-08-11');
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('el esquema "bearer" en minúsculas también funciona (RFC 7235: sin distinguir mayúsculas)', async () => {
    const { owner, empleadoUsuario, orgId } = await crearOrgConEmpleado();
    try {
      const token = await tokenDe(empleadoUsuario);
      const headers = new Headers();
      headers.set('Authorization', `bearer ${token}`);
      const respuesta = await obtenerMe(new Request('http://localhost/api/me', { headers }));
      expect(respuesta.status).toBe(200);
      const datos = await respuesta.json();
      expect(datos.memberships[0].org_id).toBe(orgId);
    } finally {
      await borrarUsuarioDePrueba(owner.id);
      await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });

  it('un header Authorization mal formado (sin "Bearer") cae al camino de cookies y recibe 401 sin sesión', async () => {
    const headers = new Headers();
    headers.set('Authorization', 'Token abc123');
    const respuesta = await obtenerMe(new Request('http://localhost/api/me', { headers }));
    expect(respuesta.status).toBe(401);
  });
});
