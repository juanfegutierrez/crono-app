import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

/**
 * Crea una base de datos Postgres real (PGlite, WASM) con el esquema de
 * Crono aplicado. Emula lo mínimo del esquema `auth` de Supabase que las
 * políticas RLS necesitan: una tabla de usuarios y la función auth.uid(),
 * controlada por una variable de sesión que comoUsuario() activa.
 */
export async function crearBaseDePrueba(): Promise<PGlite> {
  const db = new PGlite();

  await db.exec(`
    create schema if not exists auth;
    create table auth.users (id uuid primary key default gen_random_uuid());
    create or replace function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('app.current_user_id', true), '')::uuid $$;
  `);

  // Crear el rol ANTES de las migraciones: éstas referencian `to authenticated`
  // en sus políticas RLS, así que el rol debe existir cuando se ejecutan.
  // Los GRANTS se harán después, cuando las tablas existan.
  await db.exec(`
    do $$ begin
      if not exists (select from pg_roles where rolname = 'authenticated') then
        create role authenticated nosuperuser noinherit;
      end if;
    end $$;
    grant usage on schema public to authenticated;
    grant usage on schema auth to authenticated;
  `);

  const archivos = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const archivo of archivos) {
    const sql = readFileSync(path.join(MIGRATIONS_DIR, archivo), 'utf-8');
    await db.exec(sql);
  }

  // Conceder permisos sobre tablas y funciones ya creadas.
  // Rol no-superusuario sujeto a RLS, análogo al rol `authenticated` de
  // Supabase. Las tablas quedan de propiedad del rol por defecto de PGlite
  // (superusuario), así que consultar como `authenticated` sí queda sujeto
  // a las políticas — a diferencia del rol por defecto.
  await db.exec(`
    grant select, insert, update, delete on all tables in schema public to authenticated;
    grant execute on all functions in schema public to authenticated;
    grant execute on all functions in schema auth to authenticated;
  `);

  return db;
}

/** A partir de aquí, las consultas se ejecutan como este usuario autenticado (sujeto a RLS). */
export async function comoUsuario(db: PGlite, userId: string): Promise<void> {
  await db.exec(`set role authenticated`);
  await db.exec(`set app.current_user_id = '${userId}'`);
}

/** Vuelve al rol superusuario de PGlite — equivalente de prueba al service_role, que se salta RLS. */
export async function comoServicio(db: PGlite): Promise<void> {
  await db.exec(`reset role`);
  await db.exec(`reset app.current_user_id`);
}

export async function crearUsuario(db: PGlite): Promise<string> {
  await comoServicio(db);
  const resultado = await db.query<{ id: string }>(
    `insert into auth.users default values returning id`
  );
  return resultado.rows[0].id;
}
