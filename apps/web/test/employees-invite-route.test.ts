import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import {
  crearUsuarioDePrueba,
  borrarUsuarioDePrueba,
  clienteComoUsuario,
  clienteDeServicio,
  type UsuarioDePrueba,
} from './helpers';

// La ruta real usa `cookies()` de `next/headers`, que depende del
// almacenamiento por-petición que arma el runtime de Next para peticiones
// servidas de verdad. Fuera de ese contexto (aquí, corriendo bajo vitest)
// no existe tal almacenamiento, así que se sustituye por un jar de
// cookies en memoria que se llena iniciando sesión de verdad contra
// Supabase — el mismo mecanismo que usaría el navegador. Esto permite
// invocar el handler exportado de la ruta (POST) con una sesión válida,
// sin necesidad de levantar un servidor Next real ni mockear Supabase.
let cookieJar: { name: string; value: string }[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: (name: string, value: string) => {
      cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
    },
  }),
}));

const { POST } = await import('../app/api/employees/invite/route');

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

/** Deja el jar de cookies compartido con sesión real de este usuario. */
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

function peticionInvitar(body: unknown): Request {
  return new Request('http://localhost/api/employees/invite', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/employees/invite (handler real)', () => {
  it('un admin recibe 403 y no llega a crear la fila de employees ni a invitar', async () => {
    let owner: UsuarioDePrueba | undefined;
    let admin: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      admin = await crearUsuarioDePrueba();

      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa con admin' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      // Ninguna ruta de la app puede crear hoy una membresía 'admin' — se
      // inserta directo para reproducir el escenario que describe el
      // hallazgo 1 (rol admin ya existente en la organización).
      await clienteOwner.from('memberships').insert({ user_id: admin.id, org_id: orgId, rol: 'admin' });

      const correoObjetivo = `no-invitado-${randomUUID()}@crono-test.local`;
      await iniciarSesionEnCookieJar(admin.email, admin.password);
      const response = await POST(
        peticionInvitar({ email: correoObjetivo, nombre: 'Alguien', orgId })
      );

      expect(response.status).toBe(403);
      const cuerpo = await response.json();
      expect(cuerpo.error).toBe('No tienes permiso para invitar empleados en esta organización');

      // La precondición corre antes que cualquier INSERT en employees:
      // confirma que no quedó una fila huérfana ni, por lo tanto, se llegó
      // a llamar a inviteUserByEmail (esa fila es prerequisito del código
      // que hace la llamada).
      const servicio = clienteDeServicio();
      const { data: filas, error } = await servicio
        .from('employees')
        .select('id')
        .eq('org_id', orgId)
        .eq('email', correoObjetivo);
      expect(error).toBeNull();
      expect(filas).toEqual([]);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (admin) await borrarUsuarioDePrueba(admin.id);
    }
  });

  it('invitar un correo que ya tiene cuenta reutiliza esa cuenta en vez de fallar', async () => {
    let owner: UsuarioDePrueba | undefined;
    let existente: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      // Esta cuenta ya existe en auth.users antes de la invitación —
      // exactamente el escenario del hallazgo 2 (inviteUserByEmail
      // fallaría con "ya registrado").
      existente = await crearUsuarioDePrueba();

      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa que reinvita' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });

      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const response = await POST(
        peticionInvitar({ email: existente.email, nombre: 'Cuenta existente', orgId })
      );

      expect(response.status).toBe(201);
      const cuerpo = await response.json();
      expect(cuerpo.email).toBe(existente.email);

      const servicio = clienteDeServicio();
      const { data: membresia, error } = await servicio
        .from('memberships')
        .select('user_id, rol, employee_id')
        .eq('org_id', orgId)
        .eq('user_id', existente.id)
        .single();
      expect(error).toBeNull();
      expect(membresia).toMatchObject({ user_id: existente.id, rol: 'empleado', employee_id: cuerpo.id });
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (existente) await borrarUsuarioDePrueba(existente.id);
    }
  });

  it('invitar un correo nuevo llama a inviteUserByEmail con el redirectTo correcto', async () => {
    // Solo se mockea `@/lib/supabase/admin` — la sesión real, el INSERT
    // real de employees, y el listUsers() real que descarta "ya tiene
    // cuenta" siguen intactos. Esto es lo único en el archivo que puede
    // detectar una regresión si `redirectTo` cambia, se revierte, o la
    // extracción de `origin` se rompe: la otra prueba de "correo nuevo"
    // de este archivo usa a propósito un correo que YA tiene cuenta, para
    // ejercitar la rama de reutilización, así que nunca llega a invocar
    // inviteUserByEmail.
    let owner: UsuarioDePrueba | undefined;
    let cuentaInvitada: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      // Cuenta real de auth que hace de "invitado": su id es lo que el
      // mock de inviteUserByEmail devuelve, para que el INSERT real de
      // memberships (user_id -> auth.users(id) por FK) no falle. Su
      // propio email no es el que se está invitando — eso lo cubre
      // `correoNuevo`, que nunca se registra como cuenta de auth.
      cuentaInvitada = await crearUsuarioDePrueba();

      const inviteUserByEmail = vi.fn(async (email: string) => ({
        data: { user: { id: cuentaInvitada!.id, email } },
        error: null,
      }));
      vi.doMock('@/lib/supabase/admin', () => ({
        crearClienteAdmin: () => ({
          auth: {
            admin: {
              listUsers: async () => ({ data: { users: [] }, error: null }),
              inviteUserByEmail,
            },
          },
        }),
      }));
      vi.resetModules();
      const { POST: postConAdminMockeado } = await import('../app/api/employees/invite/route');

      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa que invita' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });

      const correoNuevo = `nunca-visto-${randomUUID()}@crono-test.local`;
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const response = await postConAdminMockeado(
        peticionInvitar({ email: correoNuevo, nombre: 'Persona nueva', orgId })
      );

      expect(response.status).toBe(201);
      const cuerpo = await response.json();
      expect(cuerpo.email).toBe(correoNuevo);

      expect(inviteUserByEmail).toHaveBeenCalledWith(
        correoNuevo,
        { redirectTo: expect.stringContaining('/aceptar-invitacion') }
      );

      const servicio = clienteDeServicio();
      const { data: membresia, error } = await servicio
        .from('memberships')
        .select('user_id, rol, employee_id')
        .eq('org_id', orgId)
        .eq('user_id', cuentaInvitada.id)
        .single();
      expect(error).toBeNull();
      expect(membresia).toMatchObject({ user_id: cuentaInvitada.id, rol: 'empleado', employee_id: cuerpo.id });
    } finally {
      vi.doUnmock('@/lib/supabase/admin');
      vi.resetModules();
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (cuentaInvitada) await borrarUsuarioDePrueba(cuentaInvitada.id);
    }
  });
});
