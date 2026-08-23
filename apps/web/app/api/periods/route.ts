import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';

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

  const { data: periodo, error: periodoError } = await supabase
    .from('periods')
    .select('id, mes, anio, estado, cerrado_en')
    .eq('org_id', orgId)
    .eq('mes', mes)
    .eq('anio', anio)
    .maybeSingle();
  if (periodoError) {
    console.error('Error consultando el periodo:', periodoError);
    return NextResponse.json({ error: 'No se pudo consultar el periodo' }, { status: 400 });
  }
  if (!periodo) {
    return NextResponse.json({ periodo: null, resumenes: [] });
  }

  const { data: resumenes, error: resumenesError } = await supabase
    .from('period_summaries')
    .select('employee_id, cuota_horas, minutos, valor_pesos, employees(nombre)')
    .eq('period_id', periodo.id);
  if (resumenesError) {
    console.error('Error consultando los resúmenes del periodo:', resumenesError);
    return NextResponse.json({ error: 'No se pudo consultar el periodo' }, { status: 400 });
  }

  return NextResponse.json({ periodo, resumenes });
}
