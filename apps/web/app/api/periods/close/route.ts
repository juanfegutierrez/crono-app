import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';
import { cerrarPeriodo } from '@/lib/periods/cerrarPeriodo';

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
  const mes = typeof body?.mes === 'number' ? body.mes : NaN;
  const anio = typeof body?.anio === 'number' ? body.anio : NaN;
  if (!orgId || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(anio)) {
    return NextResponse.json({ error: 'orgId, mes y anio son obligatorios' }, { status: 400 });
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
      { error: 'No tienes permiso para cerrar periodos en esta organización' },
      { status: 403 }
    );
  }

  try {
    const resultados = await cerrarPeriodo(supabase, orgId, mes, anio, user.id);
    return NextResponse.json({ resultados });
  } catch (error) {
    console.error('Error cerrando el periodo:', error);
    return NextResponse.json({ error: 'No se pudo cerrar el periodo' }, { status: 400 });
  }
}
