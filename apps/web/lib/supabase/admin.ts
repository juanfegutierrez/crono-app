import { createClient } from '@supabase/supabase-js';

/**
 * Cliente de Supabase con privilegios de servicio. Excepción sancionada
 * al principio "nunca service_role en una ruta que responde una petición
 * de usuario": se usa exclusivamente para crear la cuenta de auth de un
 * empleado invitado (admin.auth.admin.inviteUserByEmail), algo que
 * ningún usuario normal puede hacer por sí mismo. Nunca se usa para
 * leer o escribir datos de negocio en lugar del usuario — eso sigue
 * pasando siempre por crearClienteServidor() (sesión + RLS).
 */
export function crearClienteAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}
