import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario } from './helpers';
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

const { POST: cerrar } = await import('../app/api/periods/close/route');
const { GET: obtenerPeriodo } = await import('../app/api/periods/route');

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

function peticionCerrar(body: unknown): Request {
  return new Request('http://localhost/api/periods/close', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function peticionObtener(query: string): Request {
  return new Request(`http://localhost/api/periods?${query}`);
}

describe('POST /api/periods/close y GET /api/periods', () => {
  it('el owner cierra el periodo y luego lo puede consultar', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa con periodo' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      await clienteOwner.from('work_policies').insert({
        org_id: orgId,
        vigente_desde: '2026-08-01',
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: 10000,
      });
      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada' });
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-03',
        ingreso: '2026-08-03T07:00:00-05:00',
        salida: '2026-08-03T16:00:00-05:00',
      });

      await iniciarSesionEnCookieJar(owner.email, owner.password);

      const respuestaCierre = await cerrar(peticionCerrar({ orgId, mes: 8, anio: 2026 }));
      expect(respuestaCierre.status).toBe(200);
      const { resultados } = await respuestaCierre.json();
      expect(resultados).toHaveLength(1);

      const respuestaConsulta = await obtenerPeriodo(peticionObtener(`orgId=${orgId}&mes=8&anio=2026`));
      expect(respuestaConsulta.status).toBe(200);
      const { periodo, resumenes } = await respuestaConsulta.json();
      expect(periodo?.estado).toBe('cerrado');
      expect(resumenes).toHaveLength(1);
      expect(resumenes[0].employees?.nombre).toBe('Empleada');
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('un empleado no puede cerrar el periodo', async () => {
    let owner: UsuarioDePrueba | undefined;
    let empleadoUsuario: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      empleadoUsuario = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada' });
      // El owner ya tiene permiso para escribir memberships en su propia
      // organización (misma política RLS que usa la ruta real de invitar
      // empleados) — no hace falta el cliente de servicio para esto.
      await clienteOwner.from('memberships').insert({
        user_id: empleadoUsuario.id,
        org_id: orgId,
        rol: 'empleado',
        employee_id: employeeId,
      });

      await iniciarSesionEnCookieJar(empleadoUsuario.email, empleadoUsuario.password);

      const respuesta = await cerrar(peticionCerrar({ orgId, mes: 8, anio: 2026 }));
      expect(respuesta.status).toBe(403);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (empleadoUsuario) await borrarUsuarioDePrueba(empleadoUsuario.id);
    }
  });
});
