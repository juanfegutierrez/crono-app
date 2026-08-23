import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';

const OFFSET_COLOMBIA_MINUTOS = -300;
const TIPOS_VALIDOS = ['ingreso', 'salida_almuerzo', 'regreso_almuerzo', 'salida'] as const;
type Tipo = (typeof TIPOS_VALIDOS)[number];

interface EstadoDelDia {
  ingreso: string | null;
  salida_almuerzo: string | null;
  regreso_almuerzo: string | null;
  salida: string | null;
}

function fechaHoyColombia(ahora: Date): string {
  // El "día" del empleado es el día en Colombia, no el día en UTC — a las
  // 11pm en Bogotá todavía faltan 5 horas para que cambie el día en UTC.
  const local = new Date(ahora.getTime() + OFFSET_COLOMBIA_MINUTOS * 60000);
  return local.toISOString().slice(0, 10);
}

function validar(tipo: Tipo, actual: EstadoDelDia): string | null {
  switch (tipo) {
    case 'ingreso':
      return actual.ingreso ? 'Ya marcaste tu ingreso hoy' : null;
    case 'salida_almuerzo':
      if (!actual.ingreso) return 'Debes marcar tu ingreso primero';
      if (actual.salida_almuerzo) return 'Ya marcaste tu salida a almuerzo hoy';
      if (actual.salida) return 'Ya marcaste tu salida del día';
      return null;
    case 'regreso_almuerzo':
      if (!actual.salida_almuerzo) return 'Debes marcar tu salida a almuerzo primero';
      if (actual.regreso_almuerzo) return 'Ya marcaste tu regreso de almuerzo hoy';
      return null;
    case 'salida':
      if (!actual.ingreso) return 'Debes marcar tu ingreso primero';
      if (actual.salida) return 'Ya marcaste tu salida hoy';
      if (actual.salida_almuerzo && !actual.regreso_almuerzo) {
        return 'Debes marcar tu regreso de almuerzo primero';
      }
      return null;
  }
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
  const orgId = typeof body?.orgId === 'string' ? body.orgId : '';
  const tipo = typeof body?.tipo === 'string' ? body.tipo : '';
  if (!orgId || !TIPOS_VALIDOS.includes(tipo as Tipo)) {
    return NextResponse.json({ error: 'orgId y tipo son obligatorios' }, { status: 400 });
  }

  const { data: membresia, error: membresiaError } = await supabase
    .from('memberships')
    .select('employee_id')
    .eq('user_id', user.id)
    .eq('org_id', orgId)
    .maybeSingle();
  if (membresiaError) {
    console.error('Error consultando la membresía del empleado:', membresiaError);
  }
  if (membresiaError || !membresia?.employee_id) {
    return NextResponse.json(
      { error: 'No tienes un registro de empleado en esta organización' },
      { status: 403 }
    );
  }
  const employeeId = membresia.employee_id;

  const ahora = new Date();
  const fecha = fechaHoyColombia(ahora);
  const horaServidor = ahora.toISOString();

  const { data: filaExistente, error: filaError } = await supabase
    .from('time_entries')
    .select('ingreso, salida_almuerzo, regreso_almuerzo, salida')
    .eq('employee_id', employeeId)
    .eq('fecha', fecha)
    .maybeSingle();
  if (filaError) {
    console.error('Error consultando el fichaje de hoy:', filaError);
    return NextResponse.json({ error: 'No se pudo marcar la jornada' }, { status: 400 });
  }

  const actual: EstadoDelDia = filaExistente ?? {
    ingreso: null,
    salida_almuerzo: null,
    regreso_almuerzo: null,
    salida: null,
  };

  const errorValidacion = validar(tipo as Tipo, actual);
  if (errorValidacion) {
    return NextResponse.json({ error: errorValidacion }, { status: 400 });
  }

  const { data: filaActualizada, error: upsertError } = await supabase
    .from('time_entries')
    .upsert(
      { org_id: orgId, employee_id: employeeId, fecha, [tipo]: horaServidor },
      { onConflict: 'employee_id,fecha' }
    )
    .select()
    .single();
  if (upsertError) {
    console.error('Error marcando la jornada:', upsertError);
    return NextResponse.json({ error: 'No se pudo marcar la jornada' }, { status: 400 });
  }

  return NextResponse.json(filaActualizada);
}
