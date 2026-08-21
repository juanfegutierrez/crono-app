import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

/**
 * Cliente de Supabase para Route Handlers y Server Components: lee la
 * sesión de las cookies de la petición. RLS decide qué puede ver/escribir
 * este usuario — nunca se conmuta a service_role para responder una
 * petición de usuario.
 */
export async function crearClienteServidor() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Llamado desde un Server Component sin permiso de escritura
            // de cookies — el middleware ya se encarga de refrescar la
            // sesión en cada petición, así que esto es seguro de ignorar.
          }
        },
      },
    }
  );
}
