import { NextResponse } from 'next/server';
import { cuotaMensual } from '@crono/domain';
import { crearClienteServidor } from '@/lib/supabase/server';
import { aInstanteColombia, fechaHoyColombia } from '@/lib/colombia-fecha';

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
  if (!orgId) {
    return NextResponse.json({ error: 'orgId es obligatorio' }, { status: 400 });
  }

  const { data: politica, error } = await supabase
    .from('work_policies')
    .select('vigente_desde, dias_semana, descuento_almuerzo, valor_hora_ordinaria')
    .eq('org_id', orgId)
    .is('vigente_hasta', null)
    .maybeSingle();
  if (error) {
    console.error('Error consultando la política laboral:', error);
    return NextResponse.json({ error: 'No se pudo consultar la política laboral' }, { status: 400 });
  }

  return NextResponse.json({ politica });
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
  const salarioMensual = typeof body?.salarioMensual === 'number' ? body.salarioMensual : NaN;
  const diasSemana = typeof body?.diasSemana === 'number' ? body.diasSemana : NaN;
  const descuentoAlmuerzo =
    typeof body?.descuentoAlmuerzo === 'boolean' ? body.descuentoAlmuerzo : null;
  if (
    !orgId ||
    !Number.isFinite(salarioMensual) ||
    salarioMensual <= 0 ||
    !Number.isInteger(diasSemana) ||
    diasSemana < 1 ||
    diasSemana > 7 ||
    descuentoAlmuerzo === null
  ) {
    return NextResponse.json(
      { error: 'orgId, salarioMensual, diasSemana y descuentoAlmuerzo son obligatorios' },
      { status: 400 }
    );
  }

  const { data: membresia, error: membresiaError } = await supabase
    .from('memberships')
    .select('rol')
    .eq('user_id', user.id)
    .eq('org_id', orgId)
    .maybeSingle();
  if (membresiaError) {
    console.error('Error consultando la membresía del solicitante:', membresiaError);
  }
  if (!membresia || !['owner', 'admin'].includes(membresia.rol)) {
    return NextResponse.json(
      { error: 'No tienes permiso para editar la política de esta organización' },
      { status: 403 }
    );
  }

  // La tarifa se calcula y valida ANTES de tocar nada, mismo criterio que
  // POST /api/organizations tras el hallazgo Critical de la revisión final
  // del plan anterior (una tarifa inválida no debe dejar la política a
  // medio cerrar).
  const hoyColombia = aInstanteColombia(new Date());
  const cuota = cuotaMensual(hoyColombia.getUTCMonth() + 1, hoyColombia.getUTCFullYear());
  const valorHoraOrdinaria = Math.round((salarioMensual / cuota) * 100) / 100;
  const vigenteDesde = hoyColombia.toISOString().slice(0, 10);
  if (valorHoraOrdinaria <= 0) {
    return NextResponse.json(
      { error: 'El salario mensual es demasiado bajo para calcular una tarifa por hora' },
      { status: 400 }
    );
  }

  // El nuevo vigente_desde siempre es hoy, así que el único periodo cerrado
  // que un cambio de política podría corromper (en un futuro recálculo) es
  // el del mes actual — los meses pasados ya cerrados quedan fuera de rango.
  const [anioHoy, mesHoy] = fechaHoyColombia().split('-').map(Number);
  const { data: periodoActual, error: periodoError } = await supabase
    .from('periods')
    .select('estado')
    .eq('org_id', orgId)
    .eq('mes', mesHoy)
    .eq('anio', anioHoy)
    .maybeSingle();
  if (periodoError) {
    console.error('Error consultando el periodo actual:', periodoError);
    return NextResponse.json({ error: 'No se pudo verificar el periodo actual' }, { status: 400 });
  }
  if (periodoActual?.estado === 'cerrado') {
    return NextResponse.json(
      {
        error: `Ya cerraste el periodo de ${mesHoy}/${anioHoy} con la política actual; no puedes cambiar la tarifa desde antes de esa fecha`,
      },
      { status: 400 }
    );
  }

  const { data: politicaVigente, error: vigenteError } = await supabase
    .from('work_policies')
    .select('id, vigente_desde')
    .eq('org_id', orgId)
    .is('vigente_hasta', null)
    .maybeSingle();
  if (vigenteError) {
    console.error('Error consultando la política vigente:', vigenteError);
    return NextResponse.json({ error: 'No se pudo consultar la política vigente' }, { status: 400 });
  }
  if (!politicaVigente) {
    return NextResponse.json(
      { error: 'Esta organización no tiene una política laboral configurada' },
      { status: 400 }
    );
  }

  // Si la política vigente se creó hoy mismo (dos ediciones el mismo día),
  // "ayer" quedaría antes de su propio vigente_desde — un rango invertido.
  // En ese caso se cierra el mismo día en vez de un día antes.
  const ayerColombia = new Date(hoyColombia.getTime() - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const vigenteHastaAnterior =
    ayerColombia < politicaVigente.vigente_desde ? politicaVigente.vigente_desde : ayerColombia;

  const { error: cierreError } = await supabase
    .from('work_policies')
    .update({ vigente_hasta: vigenteHastaAnterior })
    .eq('id', politicaVigente.id);
  if (cierreError) {
    console.error('Error cerrando la política vigente:', cierreError);
    return NextResponse.json({ error: 'No se pudo actualizar la política laboral' }, { status: 400 });
  }

  const { data: nuevaPolitica, error: insertError } = await supabase
    .from('work_policies')
    .insert({
      org_id: orgId,
      vigente_desde: vigenteDesde,
      dias_semana: diasSemana,
      descuento_almuerzo: descuentoAlmuerzo,
      valor_hora_ordinaria: valorHoraOrdinaria,
    })
    .select('vigente_desde, dias_semana, descuento_almuerzo, valor_hora_ordinaria')
    .single();
  if (insertError) {
    console.error('Error insertando la nueva política laboral:', insertError);
    return NextResponse.json(
      { error: 'La tarifa anterior se cerró, pero no se pudo guardar la nueva. Contacta soporte.' },
      { status: 500 }
    );
  }

  return NextResponse.json(nuevaPolitica);
}
