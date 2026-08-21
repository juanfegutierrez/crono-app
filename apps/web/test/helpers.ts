import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;

/**
 * Cliente con privilegios de servicio — se salta RLS a propósito. Solo
 * para crear/borrar los datos de prueba, nunca para ejercitar el
 * comportamiento que se está probando.
 */
export function clienteDeServicio(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface UsuarioDePrueba {
  id: string;
  email: string;
  password: string;
}

export async function crearUsuarioDePrueba(): Promise<UsuarioDePrueba> {
  const email = `prueba-${randomUUID()}@crono-test.local`;
  const password = `Prueba-${randomUUID()}`;
  const admin = clienteDeServicio();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) {
    throw new Error(`No se pudo crear el usuario de prueba: ${error?.message}`);
  }
  return { id: data.user.id, email, password };
}

/**
 * Borra el usuario y las organizaciones que creó. El `error` de
 * `deleteUser` se revisa a propósito: no lanza por su cuenta, así que
 * ignorarlo dejaba fallar la limpieza en silencio y las pruebas seguían en
 * verde mientras el proyecto real acumulaba usuarios y organizaciones
 * huérfanas.
 */
export async function borrarUsuarioDePrueba(userId: string): Promise<void> {
  const admin = clienteDeServicio();
  await admin.from('organizations').delete().eq('created_by', userId);
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) {
    throw new Error(`No se pudo borrar el usuario de prueba ${userId}: ${error.message}`);
  }
}

/** Cliente autenticado como ese usuario, con la anon key — el mismo camino que usa la app real. */
export async function clienteComoUsuario(email: string, password: string): Promise<SupabaseClient> {
  const cliente = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`No se pudo iniciar sesión como el usuario de prueba: ${error.message}`);
  }
  return cliente;
}
