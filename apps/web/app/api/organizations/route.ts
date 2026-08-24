import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { cuotaMensual } from '@crono/domain';
import { crearClienteServidor } from '@/lib/supabase/server';

const OFFSET_COLOMBIA_MINUTOS = -300;

function fechaHoyColombia(ahora: Date): Date {
  return new Date(ahora.getTime() + OFFSET_COLOMBIA_MINUTOS * 60000);
}

export async function POST(request: Request) {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim() : '';
  const salarioMensual = typeof body?.salarioMensual === 'number' ? body.salarioMensual : NaN;
  const diasSemana = typeof body?.diasSemana === 'number' ? body.diasSemana : NaN;
  const descuentoAlmuerzo =
    typeof body?.descuentoAlmuerzo === 'boolean' ? body.descuentoAlmuerzo : null;
  if (
    !nombre ||
    !Number.isFinite(salarioMensual) ||
    salarioMensual <= 0 ||
    !Number.isInteger(diasSemana) ||
    diasSemana < 1 ||
    diasSemana > 7 ||
    descuentoAlmuerzo === null
  ) {
    return NextResponse.json(
      { error: 'nombre, salarioMensual, diasSemana y descuentoAlmuerzo son obligatorios' },
      { status: 400 }
    );
  }

  // La cuota mensual la calcula el motor a partir de la ley vigente — no es
  // un dato de la organización (ver spec §1). El valor de la hora ordinaria
  // se fija una sola vez, con la cuota del mes de creación en fecha de
  // Colombia (no UTC — cerca de medianoche esas dos fechas difieren);
  // cambiar el salario después queda para un plan futuro (no hay ruta de
  // edición). Se calcula y valida ANTES de insertar nada: no hay ruta de
  // DELETE sobre organizations, así que una organización creada sin
  // política laboral quedaría rota para siempre (nunca podría cerrar un
  // periodo).
  const hoyColombia = fechaHoyColombia(new Date());
  const cuota = cuotaMensual(hoyColombia.getUTCMonth() + 1, hoyColombia.getUTCFullYear());
  const valorHoraOrdinaria = Math.round((salarioMensual / cuota) * 100) / 100;
  const vigenteDesde = hoyColombia.toISOString().slice(0, 10);
  if (valorHoraOrdinaria <= 0) {
    return NextResponse.json(
      { error: 'El salario mensual es demasiado bajo para calcular una tarifa por hora' },
      { status: 400 }
    );
  }

  // El id se genera aquí, en el servidor — nunca se depende de `returning
  // id` sobre `organizations`, porque en el instante del INSERT todavía
  // no existe la membresía que la haría visible bajo RLS.
  const orgId = randomUUID();

  const { error: orgError } = await supabase
    .from('organizations')
    .insert({ id: orgId, nombre });
  if (orgError) {
    console.error('Error al insertar la organización:', orgError);
    return NextResponse.json({ error: 'No se pudo crear la organización' }, { status: 400 });
  }

  const { error: membershipError } = await supabase
    .from('memberships')
    .insert({ user_id: user.id, org_id: orgId, rol: 'owner' });
  if (membershipError) {
    console.error('Error al insertar la membresía de owner:', membershipError);
    return NextResponse.json({ error: 'No se pudo crear la organización' }, { status: 400 });
  }

  const { error: politicaError } = await supabase.from('work_policies').insert({
    org_id: orgId,
    vigente_desde: vigenteDesde,
    dias_semana: diasSemana,
    descuento_almuerzo: descuentoAlmuerzo,
    valor_hora_ordinaria: valorHoraOrdinaria,
  });
  if (politicaError) {
    console.error('Error al insertar la política laboral:', politicaError);
    return NextResponse.json(
      {
        error:
          'La organización se creó, pero no se pudo configurar su política laboral. Contacta soporte.',
        id: orgId,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({ id: orgId, nombre }, { status: 201 });
}
