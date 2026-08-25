import { describe, it, expect, vi } from 'vitest';
import { createServerClient } from '@supabase/ssr';
import { cuotaMensual } from '@crono/domain';
import { fechaHoyColombia } from '../lib/colombia-fecha';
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

const { POST } = await import('../app/api/organizations/route');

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

function peticionCrearOrg(body: unknown): Request {
  return new Request('http://localhost/api/organizations', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/organizations (con política laboral)', () => {
  it('crea la organización y su primera work_policy con la hora ordinaria calculada', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);

      const hoyColombia = new Date(fechaHoyColombia());
      const cuotaEsperada = cuotaMensual(hoyColombia.getUTCMonth() + 1, hoyColombia.getUTCFullYear());

      const respuesta = await POST(
        peticionCrearOrg({
          nombre: 'Empresa con política',
          salarioMensual: 1300000,
          diasSemana: 6,
          descuentoAlmuerzo: true,
        })
      );
      expect(respuesta.status).toBe(201);
      const { id: orgId } = await respuesta.json();

      const servicio = clienteDeServicio();
      const { data: politica, error } = await servicio
        .from('work_policies')
        .select('dias_semana, descuento_almuerzo, valor_hora_ordinaria')
        .eq('org_id', orgId)
        .single();
      expect(error).toBeNull();
      expect(politica).toMatchObject({
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: Math.round((1300000 / cuotaEsperada) * 100) / 100,
      });
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('rechaza la creación si falta algún dato de la política', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);

      const respuesta = await POST(peticionCrearOrg({ nombre: 'Sin política' }));
      expect(respuesta.status).toBe(400);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });
});
