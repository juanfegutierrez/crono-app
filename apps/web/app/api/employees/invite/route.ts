import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { crearClienteServidor } from '@/lib/supabase/server';
import { crearClienteAdmin } from '@/lib/supabase/admin';

export async function POST(request: Request) {
  const supabase = await crearClienteServidor();
  const { origin } = new URL(request.url);
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim() : '';
  const orgId = typeof body?.orgId === 'string' ? body.orgId : '';
  if (!email || !nombre || !orgId) {
    return NextResponse.json(
      { error: 'email, nombre y orgId son obligatorios' },
      { status: 400 }
    );
  }

  // Precondición de autorización a nivel de ruta: employees_insert permite
  // owner Y admin, pero memberships_write solo permite owner. Sin este
  // chequeo, un admin pasaría el INSERT de employees, dispararía un correo
  // real de invitación y recién ahí fallaría por RLS en memberships,
  // dejando una fila de employees huérfana y a un desconocido invitado a
  // una organización en la que nunca queda vinculado. Se verifica aquí,
  // antes de tocar employees o enviar ningún correo, para que la ruta
  // exija lo mismo que su paso más estricto río abajo.
  const { data: membresiaSolicitante, error: membresiaError } = await supabase
    .from('memberships')
    .select('rol')
    .eq('user_id', user.id)
    .eq('org_id', orgId)
    .maybeSingle();
  if (membresiaError || membresiaSolicitante?.rol !== 'owner') {
    return NextResponse.json(
      { error: 'No tienes permiso para invitar empleados en esta organización' },
      { status: 403 }
    );
  }

  // Única llamada de toda la ruta que usa el cliente de servicio: crear
  // la cuenta de auth de otra persona no lo puede hacer un usuario
  // normal. Todo lo demás en esta función sigue usando la sesión del
  // owner/admin que hace la petición.
  const admin = crearClienteAdmin();

  // Si ya existe una cuenta de auth con este correo, inviteUserByEmail
  // falla siempre (Supabase la reporta como ya registrada) y para
  // entonces el INSERT de employees ya se hizo — employees no tiene
  // política de DELETE a propósito, así que cada reintento dejaría otra
  // fila huérfana. Se reutiliza la cuenta existente en vez de intentar
  // invitarla de nuevo.
  const { data: usuariosExistentes, error: listUsersError } = await admin.auth.admin.listUsers();
  if (listUsersError) {
    console.error('Error listando usuarios existentes:', listUsersError);
    return NextResponse.json({ error: 'No se pudo enviar la invitación' }, { status: 400 });
  }
  const usuarioExistente = usuariosExistentes.users.find((u) => u.email === email);

  // El id se genera aquí, en el servidor — mismo motivo que en la
  // creación de organizaciones: nunca depender de RETURNING sobre una
  // fila recién insertada bajo RLS.
  const employeeId = randomUUID();
  const { error: employeeError } = await supabase
    .from('employees')
    .insert({ id: employeeId, org_id: orgId, nombre, email });
  if (employeeError) {
    console.error('Error creando empleado:', employeeError);
    return NextResponse.json({ error: 'No se pudo crear el empleado' }, { status: 400 });
  }

  let invitedUserId: string;
  if (usuarioExistente) {
    invitedUserId = usuarioExistente.id;
  } else {
    // El enlace del correo apunta al endpoint /auth/v1/verify del propio
    // Supabase, no a esta app: allí se verifica el token server-side y desde
    // allí se redirige a este `redirectTo` con la sesión ya creada, en el
    // fragmento de la URL (#access_token=...). inviteUserByEmail no soporta
    // PKCE (el navegador que invita no es el que acepta), así que no hay
    // ningún `?token_hash=` que esta app pueda verificar por su cuenta: el
    // destino correcto es directamente la página que pide la contraseña.
    const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
      email,
      { redirectTo: `${origin}/aceptar-invitacion` }
    );
    if (inviteError || !inviteData.user) {
      console.error('Error invitando usuario:', inviteError);
      // El registro de employees ya quedó creado y no se revierte
      // automáticamente — employees no tiene política de DELETE a
      // propósito (ver plan del esquema, "borrado en duro no"). Misma
      // limitación conocida que la creación de organizaciones: una
      // operación transaccional real queda para un futuro RPC.
      return NextResponse.json({ error: 'No se pudo enviar la invitación' }, { status: 400 });
    }
    invitedUserId = inviteData.user.id;
  }

  const { error: membershipError } = await supabase.from('memberships').insert({
    user_id: invitedUserId,
    org_id: orgId,
    rol: 'empleado',
    employee_id: employeeId,
  });
  if (membershipError) {
    console.error('Error creando membresía:', membershipError);
    return NextResponse.json(
      { error: 'No se pudo vincular la invitación a la organización' },
      { status: 400 }
    );
  }

  return NextResponse.json({ id: employeeId, email, nombre }, { status: 201 });
}
