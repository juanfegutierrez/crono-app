import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { crearClienteServidor } from '@/lib/supabase/server';

export async function POST(request: Request) {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim() : '';
  if (!nombre) {
    return NextResponse.json(
      { error: 'El nombre de la organización es obligatorio' },
      { status: 400 }
    );
  }

  // El id se genera aquí, en el servidor — nunca se depende de `returning
  // id` sobre `organizations`, porque en el instante del INSERT todavía
  // no existe la membresía que la haría visible bajo RLS (ver spec del
  // plan de esquema, migración 0013).
  const orgId = randomUUID();

  const { error: orgError } = await supabase
    .from('organizations')
    .insert({ id: orgId, nombre });
  if (orgError) {
    // El mensaje crudo de Postgres puede delatar nombres de políticas RLS y
    // de restricciones: se registra en el servidor y al cliente va uno genérico.
    console.error('Error al insertar la organización:', orgError);
    return NextResponse.json({ error: 'No se pudo crear la organización' }, { status: 400 });
  }

  const { error: membershipError } = await supabase
    .from('memberships')
    .insert({ user_id: user.id, org_id: orgId, rol: 'owner' });
  if (membershipError) {
    console.error('Error al insertar la membresía de owner:', membershipError);
    return NextResponse.json({ error: 'No se pudo crear la organización' }, { status: 400 });
  }

  return NextResponse.json({ id: orgId, nombre }, { status: 201 });
}
