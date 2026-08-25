import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { crearClienteServidor } from './server';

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

/**
 * Extrae el token del header Authorization: Bearer <token>, o null si no
 * viene o está mal formado. El esquema se compara sin distinguir
 * mayúsculas/minúsculas (RFC 7235) y se tolera espacio extra; un token
 * vacío después de "Bearer" también cuenta como "no viene".
 */
export function tokenMovilDe(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const partes = header.trim().split(/\s+/);
  if (partes.length !== 2 || partes[0].toLowerCase() !== 'bearer') return null;
  const token = partes[1].trim();
  return token.length > 0 ? token : null;
}

/**
 * Resuelve el cliente de Supabase y el usuario autenticado para una
 * petición, sea por cookies (web) o por un Bearer token (móvil) — un solo
 * punto de decisión en vez de repetir en cada ruta las dos ramas
 * acopladas (qué cliente construir, qué argumento pasarle a getUser).
 * Rechaza explícitamente un usuario cuyo rol no sea 'authenticated' —
 * hoy un JWT de service_role/anon ya fallaría antes en getUser() (no
 * tiene `sub`), pero esto lo deja exigido por el código, no implícito
 * por cómo GoTrue valida hoy.
 */
export async function autenticarPeticion(
  request: Request
): Promise<{ supabase: SupabaseClient; user: User | null }> {
  const tokenMovil = tokenMovilDe(request);
  const supabase = tokenMovil ? crearClienteMovil(tokenMovil) : await crearClienteServidor();
  const {
    data: { user },
  } = tokenMovil ? await supabase.auth.getUser(tokenMovil) : await supabase.auth.getUser();
  if (user && user.role !== 'authenticated') {
    return { supabase, user: null };
  }
  return { supabase, user };
}
