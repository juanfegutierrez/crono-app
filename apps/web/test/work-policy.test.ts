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

async function tarifaEsperada(salarioMensual: number): Promise<number> {
  const { cuotaMensual } = await import('@crono/domain');
  const { fechaHoyColombia } = await import('../lib/colombia-fecha');
  const [anioHoy, mesHoy] = fechaHoyColombia().split('-').map(Number);
  return Math.round((salarioMensual / cuotaMensual(mesHoy, anioHoy)) * 100) / 100;
}

describe('GET/PUT /api/organizations/work-policy', () => {
  it('un owner cierra la política vigente e inserta una nueva', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa con política editable');

      // La política que crea la organización queda con vigente_desde = hoy.
      // Se atrasa artificialmente para ejercitar la rama "normal" (cerrar e
      // insertar), no la de "editar el mismo día" (actualizar en el sitio) —
      // esa rama tiene su propia prueba más abajo.
      const servicio = clienteDeServicio();
      await servicio
        .from('work_policies')
        .update({ vigente_desde: '2020-01-01' })
        .eq('org_id', orgId);

      const { fechaHoyColombia } = await import('../lib/colombia-fecha');
      const hoy = fechaHoyColombia();
      const ayer = new Date(new Date(`${hoy}T00:00:00Z`).getTime() - 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);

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
      expect(nuevaPolitica.vigente_desde).toBe(hoy);
      const tarifaNueva = await tarifaEsperada(2000000);
      expect(nuevaPolitica.valor_hora_ordinaria).toBe(tarifaNueva);

      const { data: filas } = await servicio
        .from('work_policies')
        .select('vigente_desde, vigente_hasta, dias_semana, valor_hora_ordinaria')
        .eq('org_id', orgId)
        .order('vigente_desde');
      expect(filas).toHaveLength(2);
      expect(filas![0].vigente_desde).toBe('2020-01-01');
      expect(filas![0].vigente_hasta).toBe(ayer);
      expect(filas![0].dias_semana).toBe(6);
      expect(filas![1].vigente_desde).toBe(hoy);
      expect(filas![1].vigente_hasta).toBeNull();
      expect(filas![1].dias_semana).toBe(5);
      expect(filas![1].valor_hora_ordinaria).toBe(tarifaNueva);

      const respuestaGetDespues = await GET(peticionGet(orgId));
      const { politica: politicaDespues } = await respuestaGetDespues.json();
      expect(politicaDespues.dias_semana).toBe(5);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('editar dos veces el mismo día actualiza la misma fila en vez de duplicarla', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa con doble edición');

      await PUT(peticionPut({ orgId, salarioMensual: 1500000, diasSemana: 6, descuentoAlmuerzo: true }));
      await PUT(peticionPut({ orgId, salarioMensual: 1600000, diasSemana: 5, descuentoAlmuerzo: false }));

      const { fechaHoyColombia } = await import('../lib/colombia-fecha');
      const hoy = fechaHoyColombia();

      const servicio = clienteDeServicio();
      const { data: filas } = await servicio
        .from('work_policies')
        .select('vigente_desde, vigente_hasta, dias_semana, descuento_almuerzo, valor_hora_ordinaria')
        .eq('org_id', orgId);
      // La organización arranca con 1 fila (vigente_desde = hoy) y ambas PUT
      // caen el mismo día — nunca se cierra ni se inserta, solo se
      // actualiza esa misma fila, así que sigue habiendo exactamente 1 fila
      // con los valores de la SEGUNDA edición.
      expect(filas).toHaveLength(1);
      expect(filas![0].vigente_desde).toBe(hoy);
      expect(filas![0].vigente_hasta).toBeNull();
      expect(filas![0].dias_semana).toBe(5);
      expect(filas![0].descuento_almuerzo).toBe(false);
      const tarifaSegundaEdicion = await tarifaEsperada(1600000);
      expect(filas![0].valor_hora_ordinaria).toBe(tarifaSegundaEdicion);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('sin política vigente, la PUT inserta una nueva en vez de fallar', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa sin política vigente');

      // Simula el estado irrecuperable que Finding 1/2 corrigen: por lo que
      // sea (falla previa, dato corrupto) la organización se queda sin
      // ninguna fila de work_policies vigente.
      const servicio = clienteDeServicio();
      await servicio.from('work_policies').delete().eq('org_id', orgId);

      const respuesta = await PUT(
        peticionPut({ orgId, salarioMensual: 2000000, diasSemana: 5, descuentoAlmuerzo: false })
      );
      expect(respuesta.status).toBe(200);
      const politica = await respuesta.json();
      expect(politica.dias_semana).toBe(5);
      const tarifaEsperadaValor = await tarifaEsperada(2000000);
      expect(politica.valor_hora_ordinaria).toBe(tarifaEsperadaValor);

      const { data: filas } = await servicio
        .from('work_policies')
        .select('vigente_hasta')
        .eq('org_id', orgId);
      expect(filas).toHaveLength(1);
      expect(filas![0].vigente_hasta).toBeNull();
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('rechaza un salarioMensual que desborda la columna numeric(12,2)', async () => {
    let owner: UsuarioDePrueba | undefined;
    try {
      owner = await crearUsuarioDePrueba();
      await iniciarSesionEnCookieJar(owner.email, owner.password);
      const orgId = await crearOrgDePrueba('Empresa con salario desbordado');

      const respuesta = await PUT(
        peticionPut({ orgId, salarioMensual: 2_000_000_000_000, diasSemana: 5, descuentoAlmuerzo: false })
      );
      expect(respuesta.status).toBe(400);

      const servicio = clienteDeServicio();
      const tarifaOriginal = await tarifaEsperada(1300000);
      const { data: filaSinCambios } = await servicio
        .from('work_policies')
        .select('valor_hora_ordinaria')
        .eq('org_id', orgId)
        .single();
      expect(filaSinCambios?.valor_hora_ordinaria).toBe(tarifaOriginal);
      const { data: filas } = await servicio.from('work_policies').select('id').eq('org_id', orgId);
      expect(filas).toHaveLength(1);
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

      const tarifaOriginal = await tarifaEsperada(1300000);
      const { data: filaSinCambios } = await servicio
        .from('work_policies')
        .select('valor_hora_ordinaria')
        .eq('org_id', orgId)
        .single();
      expect(filaSinCambios?.valor_hora_ordinaria).toBe(tarifaOriginal);
      const { data: filas } = await servicio.from('work_policies').select('id').eq('org_id', orgId);
      expect(filas).toHaveLength(1);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });
});
