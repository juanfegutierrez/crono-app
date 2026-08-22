import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { crearClienteServidor } from '@/lib/supabase/server';
import { crearClienteAdmin } from '@/lib/supabase/admin';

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
  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim() : '';
  const orgId = typeof body?.orgId === 'string' ? body.orgId : '';
  if (!email || !nombre || !orgId) {
    return NextResponse.json(
      { error: 'email, nombre y orgId son obligatorios' },
      { status: 400 }
    );
  }

  // El id se genera aquí, en el servidor — mismo motivo que en la
  // creación de organizaciones: nunca depender de RETURNING sobre una
  // fila recién insertada bajo RLS.
  const employeeId = randomUUID();
  const { error: employeeError } = await supabase
    .from('employees')
    .insert({ id: employeeId, org_id: orgId, nombre, email });
  if (employeeError) {
    console.error('Error creando empleado:', employeeError.message);
    return NextResponse.json({ error: 'No se pudo crear el empleado' }, { status: 400 });
  }

  // Única llamada de toda la ruta que usa el cliente de servicio: crear
  // la cuenta de auth de otra persona no lo puede hacer un usuario
  // normal. Todo lo demás en esta función sigue usando la sesión del
  // owner/admin que hace la petición.
  const admin = crearClienteAdmin();
  const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email);
  if (inviteError || !inviteData.user) {
    console.error('Error invitando usuario:', inviteError?.message);
    // El registro de employees ya quedó creado y no se revierte
    // automáticamente — employees no tiene política de DELETE a
    // propósito (ver plan del esquema, "borrado en duro no"). Misma
    // limitación conocida que la creación de organizaciones: una
    // operación transaccional real queda para un futuro RPC.
    return NextResponse.json({ error: 'No se pudo enviar la invitación' }, { status: 400 });
  }

  const { error: membershipError } = await supabase.from('memberships').insert({
    user_id: inviteData.user.id,
    org_id: orgId,
    rol: 'empleado',
    employee_id: employeeId,
  });
  if (membershipError) {
    console.error('Error creando membresía:', membershipError.message);
    return NextResponse.json(
      { error: 'No se pudo vincular la invitación a la organización' },
      { status: 400 }
    );
  }

  return NextResponse.json({ id: employeeId, email, nombre }, { status: 201 });
}
