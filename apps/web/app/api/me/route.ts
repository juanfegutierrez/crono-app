import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';
import { crearClienteMovil, tokenMovilDe } from '@/lib/supabase/mobile';

export async function GET(request: Request) {
  const tokenMovil = tokenMovilDe(request);
  const supabase = tokenMovil ? crearClienteMovil(tokenMovil) : await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = tokenMovil ? await supabase.auth.getUser(tokenMovil) : await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const { data: memberships, error } = await supabase
    .from('memberships')
    .select('org_id, rol, organizations(nombre)')
    .eq('user_id', user.id);
  if (error) {
    // El mensaje crudo de Postgres puede delatar nombres de políticas RLS y
    // de restricciones: se registra en el servidor y al cliente va uno genérico.
    console.error('Error al consultar las membresías:', error);
    return NextResponse.json({ error: 'No se pudo consultar la sesión' }, { status: 400 });
  }

  return NextResponse.json({ userId: user.id, email: user.email, memberships });
}
