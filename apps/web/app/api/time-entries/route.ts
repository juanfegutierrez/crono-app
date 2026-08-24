import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';

const OFFSET_COLOMBIA_MINUTOS = -300;

function fechaColombiaDe(isoString: string): string | null {
  const instante = new Date(isoString).getTime();
  if (!Number.isFinite(instante)) return null;
  return new Date(instante + OFFSET_COLOMBIA_MINUTOS * 60000).toISOString().slice(0, 10);
}

export async function GET(request: Request) {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get('orgId');
  const mes = Number(searchParams.get('mes'));
  const anio = Number(searchParams.get('anio'));
  if (!orgId || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(anio)) {
    return NextResponse.json({ error: 'orgId, mes y anio son obligatorios' }, { status: 400 });
  }

  const desde = `${anio}-${String(mes).padStart(2, '0')}-01`;
  const diasEnMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const hasta = `${anio}-${String(mes).padStart(2, '0')}-${String(diasEnMes).padStart(2, '0')}`;

  const { data: entries, error } = await supabase
    .from('time_entries')
    .select(
      'id, org_id, employee_id, fecha, ingreso, salida_almuerzo, regreso_almuerzo, salida, origen, estado'
    )
    .eq('org_id', orgId)
    .gte('fecha', desde)
    .lte('fecha', hasta)
    .order('fecha');
  if (error) {
    console.error('Error listando fichajes:', error);
    return NextResponse.json({ error: 'No se pudo consultar los fichajes' }, { status: 400 });
  }

  return NextResponse.json({ entries });
}

export async function PUT(request: Request) {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === 'string' ? body.orgId : '';
  const employeeId = typeof body?.employeeId === 'string' ? body.employeeId : '';
  const fecha = typeof body?.fecha === 'string' ? body.fecha : '';
  if (!orgId || !employeeId || !fecha) {
    return NextResponse.json(
      { error: 'orgId, employeeId y fecha son obligatorios' },
      { status: 400 }
    );
  }

  // Precondición de autorización a nivel de ruta: RLS técnicamente le
  // permitiría a un empleado corregir su propia fila en borrador, pero la
  // corrección manual (sin la validación secuencial de /marcar) es
  // intencionalmente solo para owner/admin — ver spec §6.
  const { data: membresiaSolicitante, error: membresiaSolicitanteError } = await supabase
    .from('memberships')
    .select('rol')
    .eq('user_id', user.id)
    .eq('org_id', orgId)
    .maybeSingle();
  if (membresiaSolicitanteError) {
    console.error('Error consultando la membresía del solicitante:', membresiaSolicitanteError);
  }
  if (!membresiaSolicitante || !['owner', 'admin'].includes(membresiaSolicitante.rol)) {
    return NextResponse.json(
      { error: 'No tienes permiso para corregir fichajes en esta organización' },
      { status: 403 }
    );
  }

  // Validar que el empleado pertenece a la organización (evitar crear filas
  // de time_entries con employee_id de otra org)
  const { data: empleadoDelOrg, error: empleadoDelOrgError } = await supabase
    .from('employees')
    .select('id')
    .eq('id', employeeId)
    .eq('org_id', orgId)
    .maybeSingle();
  if (empleadoDelOrgError) {
    console.error('Error consultando el empleado de la organización:', empleadoDelOrgError);
  }
  if (!empleadoDelOrg) {
    return NextResponse.json(
      { error: 'El empleado no pertenece a esta organización' },
      { status: 400 }
    );
  }

  const ingreso = typeof body?.ingreso === 'string' ? body.ingreso : null;
  const salidaAlmuerzo = typeof body?.salidaAlmuerzo === 'string' ? body.salidaAlmuerzo : null;
  const regresoAlmuerzo = typeof body?.regresoAlmuerzo === 'string' ? body.regresoAlmuerzo : null;
  const salida = typeof body?.salida === 'string' ? body.salida : null;

  // Cada hora corregida debe caer en el mismo día (Colombia) que `fecha` —
  // si no, la jornada quedaría clasificada bajo un domingo/festivo/mes
  // incorrecto en el motor de liquidación (ver liquidate-entry.ts).
  for (const [campo, valor] of [
    ['ingreso', ingreso],
    ['salidaAlmuerzo', salidaAlmuerzo],
    ['regresoAlmuerzo', regresoAlmuerzo],
    ['salida', salida],
  ] as const) {
    if (valor && fechaColombiaDe(valor) !== fecha) {
      return NextResponse.json(
        { error: `La hora de ${campo} no corresponde a la fecha ${fecha}` },
        { status: 400 }
      );
    }
  }

  const { data: existente } = await supabase
    .from('time_entries')
    .select('id, ingreso, salida_almuerzo, regreso_almuerzo, salida')
    .eq('employee_id', employeeId)
    .eq('fecha', fecha)
    .maybeSingle();

  const { data: actualizada, error: upsertError } = await supabase
    .from('time_entries')
    .upsert(
      {
        org_id: orgId,
        employee_id: employeeId,
        fecha,
        ingreso,
        salida_almuerzo: salidaAlmuerzo,
        regreso_almuerzo: regresoAlmuerzo,
        salida,
      },
      { onConflict: 'employee_id,fecha' }
    )
    .select()
    .single();
  if (upsertError) {
    console.error('Error corrigiendo el fichaje:', upsertError);
    return NextResponse.json({ error: 'No se pudo corregir el fichaje' }, { status: 400 });
  }

  // Bitácora inmutable de la corrección — qué había antes (o nada, si el
  // día no existía) y qué quedó después, igual que ya hace el módulo
  // original de Fénix. Si esto falla no se revierte la corrección (ya
  // aplicada y correcta): se registra el fallo y se sigue.
  const { error: auditError } = await supabase.from('audit_log').insert({
    org_id: orgId,
    entidad: 'time_entries',
    entidad_id: actualizada.id,
    antes: existente ?? null,
    despues: actualizada,
    actor: user.id,
  });
  if (auditError) {
    console.error('Error registrando la bitácora del fichaje:', auditError);
  }

  return NextResponse.json(actualizada);
}
