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
  if (!orgId) {
    return NextResponse.json({ error: 'Falta el parámetro orgId' }, { status: 400 });
  }

  const { data: employees, error } = await supabase
    .from('employees')
    .select('id, nombre, email, activo')
    .eq('org_id', orgId)
    .order('nombre');
  if (error) {
    console.error('Error listando empleados:', error.message);
    return NextResponse.json({ error: 'No se pudo consultar los empleados' }, { status: 400 });
  }

  return NextResponse.json({ employees });
}
