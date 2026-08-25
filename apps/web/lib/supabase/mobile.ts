import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Cliente de Supabase para las rutas que consume la app Android — nunca
 * cookies, siempre el JWT que el cliente ya obtuvo al iniciar sesión
 * (supabase-kt en Android). RLS decide qué puede ver/escribir, igual que
 * con el cliente de cookies — nunca service_role.
 */
export function crearClienteMovil(token: string): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    }
  );
}

/** Extrae el token del header Authorization: Bearer <token>, o null si no viene. */
export function tokenMovilDe(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length);
}
