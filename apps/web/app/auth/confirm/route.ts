import { NextResponse } from 'next/server';
import { crearClienteServidor } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const { origin, searchParams } = new URL(request.url);
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type');

  if (!tokenHash || !type) {
    return NextResponse.redirect(`${origin}/auth/confirm-error`);
  }

  const supabase = await crearClienteServidor();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    console.error('Error verificando el enlace de invitación:', error);
    return NextResponse.redirect(`${origin}/auth/confirm-error`);
  }

  return NextResponse.redirect(`${origin}/aceptar-invitacion`);
}
