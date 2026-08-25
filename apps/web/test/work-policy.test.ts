import { describe, it, expect, vi } from 'vitest';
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

const { GET, PUT } = await import('../app/api/organizations/work-policy/route');
const { POST: crearOrganizacion } = await import('../app/api/organizations/route');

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

function peticionGet(orgId: string): Request {
  return new Request(`http://localhost/api/organizations/work-policy?orgId=${orgId}`);
}

function peticionPut(body: unknown): Request {
  return new Request('http://localhost/api/organizations/work-policy', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function crearOrgDePrueba(nombre: string): Promise<string> {
  const respuesta = await crearOrganizacion(
    new Request('http://localhost/api/organizations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        nombre,
        salarioMensual: 1300000,
        diasSemana: 6,
        descuentoAlmuerzo: true,
      }),
    })
  );
  const { id } = await respuesta.json();
  return id;
}

describe('GET/PUT /api/organizations/work-policy', () => {
  it('un owner cierra la política vigente e inserta una nueva', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa con política editable');

      const respuestaGetAntes = await GET(peticionGet(orgId));
      const { politica: politicaAntes } = await respuestaGetAntes.json();
      expect(politicaAntes.dias_semana).toBe(6);

      const respuestaPut = await PUT(
        peticionPut({ orgId, salarioMensual: 2000000, diasSemana: 5, descuentoAlmuerzo: false })
      );
      expect(respuestaPut.status).toBe(200);
      const nuevaPolitica = await respuestaPut.json();
      expect(nuevaPolitica.dias_semana).toBe(5);
      expect(nuevaPolitica.descuento_almuerzo).toBe(false);

      const servicio = clienteDeServicio();
      const { data: filas } = await servicio
        .from('work_policies')
        .select('vigente_desde, vigente_hasta, dias_semana')
        .eq('org_id', orgId)
        .order('vigente_desde');
      expect(filas).toHaveLength(2);
      expect(filas![0].vigente_hasta).not.toBeNull();
      expect(filas![0].dias_semana).toBe(6);
      expect(filas![1].vigente_hasta).toBeNull();
      expect(filas![1].dias_semana).toBe(5);

      const respuestaGetDespues = await GET(peticionGet(orgId));
      const { politica: politicaDespues } = await respuestaGetDespues.json();
      expect(politicaDespues.dias_semana).toBe(5);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('editar dos veces el mismo día no deja un rango de fechas invertido', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa con doble edición');

      await PUT(peticionPut({ orgId, salarioMensual: 1500000, diasSemana: 6, descuentoAlmuerzo: true }));
      await PUT(peticionPut({ orgId, salarioMensual: 1600000, diasSemana: 6, descuentoAlmuerzo: true }));

      const servicio = clienteDeServicio();
      const { data: filas } = await servicio
        .from('work_policies')
        .select('vigente_desde, vigente_hasta')
        .eq('org_id', orgId)
        .order('vigente_desde')
        .order('vigente_hasta', { nullsFirst: false });
      expect(filas).toHaveLength(3);
      for (const fila of filas!) {
        if (fila.vigente_hasta) {
          expect(fila.vigente_hasta >= fila.vigente_desde).toBe(true);
        }
      }
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('un empleado recibe 403 al intentar editar', async () => {
    let owner: UsuarioDePrueba | undefined;
    let empleado: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa para probar 403');

      empleado = await crearUsuarioDePrueba();
      const servicio = clienteDeServicio();
      const { data: empleadoFila } = await servicio
        .from('employees')
        .insert({ org_id: orgId, nombre: 'Empleado de prueba', activo: true })
        .select('id')
        .single();
      await servicio
        .from('memberships')
        .insert({ user_id: empleado.id, org_id: orgId, rol: 'empleado', employee_id: empleadoFila!.id });

      await iniciarSesionEnCookieJar(empleado.email, empleado.password);
      const respuesta = await PUT(
        peticionPut({ orgId, salarioMensual: 2000000, diasSemana: 5, descuentoAlmuerzo: false })
      );
      expect(respuesta.status).toBe(403);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
      if (empleado) await borrarUsuarioDePrueba(empleado.id);
    }
  });

  it('rechaza el cambio si el periodo del mes actual ya está cerrado', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa con periodo cerrado');

      const { fechaHoyColombia } = await import('../lib/colombia-fecha');
      const [anioHoy, mesHoy] = fechaHoyColombia().split('-').map(Number);
      const servicio = clienteDeServicio();
      await servicio.from('periods').insert({ org_id: orgId, mes: mesHoy, anio: anioHoy, estado: 'cerrado' });

      const respuesta = await PUT(
        peticionPut({ orgId, salarioMensual: 2000000, diasSemana: 5, descuentoAlmuerzo: false })
      );
      expect(respuesta.status).toBe(400);

      const { data: filas } = await servicio.from('work_policies').select('id').eq('org_id', orgId);
      expect(filas).toHaveLength(1);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });
});
