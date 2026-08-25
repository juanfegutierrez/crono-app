import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cerrarPeriodo } from '../lib/periods/cerrarPeriodo';
import { crearUsuarioDePrueba, borrarUsuarioDePrueba, clienteComoUsuario, clienteDeServicio } from './helpers';
import type { UsuarioDePrueba } from './helpers';

describe('cerrarPeriodo', () => {
  it('liquida a los empleados con días completos y excluye los incompletos', async () => {
    let owner: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      owner = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa a cerrar' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      await clienteOwner.from('work_policies').insert({
        org_id: orgId,
        vigente_desde: '2026-08-01',
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: 10000,
      });

      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada completa' });

      // Un día completo, normal, entre semana.
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-03',
        ingreso: '2026-08-03T07:00:00-05:00',
        salida_almuerzo: '2026-08-03T12:00:00-05:00',
        regreso_almuerzo: '2026-08-03T13:00:00-05:00',
        salida: '2026-08-03T16:00:00-05:00',
      });
      // Un día incompleto: marcó ingreso, nunca marcó salida.
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-04',
        ingreso: '2026-08-04T07:00:00-05:00',
      });

      const resultados = await cerrarPeriodo(clienteOwner, orgId, 8, 2026, owner.id);
      expect(resultados).toHaveLength(1);
      const [resultadoEmpleado] = resultados;
      expect(resultadoEmpleado.employeeId).toBe(employeeId);
      expect(resultadoEmpleado.diasIncompletos).toEqual(['2026-08-04']);
      // 480 minutos trabajados (07:00-12:00 + 13:00-16:00 con descuento almuerzo) = 80000 pesos
      // 2 festivos (2026-08-07, 2026-08-17) creditados por motor = 140000 pesos
      // Total esperado: 220000 pesos
      expect(resultadoEmpleado.resultado.valorPesos.total).toBe(220000);
      expect(resultadoEmpleado.resultado.minutos.ordinarioDiurno).toBe(1320); // 480 trabajados + 2×420 festivos
      expect(resultadoEmpleado.resultado.cuotaHoras).toBe(168);

      const { data: periodo } = await servicio
        .from('periods')
        .select('id, estado, cerrado_por')
        .eq('org_id', orgId)
        .eq('mes', 8)
        .eq('anio', 2026)
        .single();
      expect(periodo?.estado).toBe('cerrado');
      expect(periodo?.cerrado_por).toBe(owner.id);

      const { data: resumen } = await servicio
        .from('period_summaries')
        .select('cuota_horas, valor_pesos')
        .eq('org_id', orgId)
        .eq('employee_id', employeeId)
        .single();
      expect(resumen?.valor_pesos.total).toBe(resultadoEmpleado.resultado.valorPesos.total);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('cerrar dos veces recalcula en vez de duplicar', async () => {
    let owner: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      owner = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa a recerrar' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });
      await clienteOwner.from('work_policies').insert({
        org_id: orgId,
        vigente_desde: '2026-08-01',
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: 10000,
      });

      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada a corregir' });
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-03',
        ingreso: '2026-08-03T07:00:00-05:00',
        salida: '2026-08-03T15:00:00-05:00',
      });

      await cerrarPeriodo(clienteOwner, orgId, 8, 2026, owner.id);

      // Se corrige la salida y se vuelve a cerrar.
      await clienteOwner
        .from('time_entries')
        .update({ salida: '2026-08-03T16:00:00-05:00' })
        .eq('employee_id', employeeId)
        .eq('fecha', '2026-08-03');
      await cerrarPeriodo(clienteOwner, orgId, 8, 2026, owner.id);

      const { data: periodos } = await servicio
        .from('periods')
        .select('id')
        .eq('org_id', orgId)
        .eq('mes', 8)
        .eq('anio', 2026);
      expect(periodos).toHaveLength(1);

      const { data: resumenes } = await servicio
        .from('period_summaries')
        .select('valor_pesos')
        .eq('org_id', orgId)
        .eq('employee_id', employeeId);
      expect(resumenes).toHaveLength(1);
      // Tras corregir salida de 15:00 a 16:00: 540 minutos trabajados (07:00-16:00) = 90000 pesos
      // Más 2 festivos creditados = 140000 pesos
      // Total esperado tras corrección: 230000 pesos
      expect(resumenes?.[0]?.valor_pesos?.total).toBe(230000);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });

  it('cuando dos políticas empatan en vigente_desde, usa la más reciente (created_at) para desempatar', async () => {
    let owner: UsuarioDePrueba | undefined;
    const servicio = clienteDeServicio();
    try {
      owner = await crearUsuarioDePrueba();
      const clienteOwner = await clienteComoUsuario(owner.email, owner.password);
      const orgId = randomUUID();
      await clienteOwner.from('organizations').insert({ id: orgId, nombre: 'Empresa con políticas empatadas' });
      await clienteOwner.from('memberships').insert({ user_id: owner.id, org_id: orgId, rol: 'owner' });

      // Dos políticas con el MISMO vigente_desde (simula el estado que
      // dejaría una corrección manual en la base o la condición de carrera
      // ya documentada como riesgo aceptado) — cerrarPeriodo debe usar la
      // más reciente (created_at), nunca una elegida al azar.
      await clienteOwner.from('work_policies').insert({
        org_id: orgId,
        vigente_desde: '2026-08-01',
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: 10000,
      });
      await clienteOwner.from('work_policies').insert({
        org_id: orgId,
        vigente_desde: '2026-08-01',
        dias_semana: 6,
        descuento_almuerzo: true,
        valor_hora_ordinaria: 20000,
      });

      const employeeId = randomUUID();
      await clienteOwner.from('employees').insert({ id: employeeId, org_id: orgId, nombre: 'Empleada con empate' });
      await clienteOwner.from('time_entries').insert({
        org_id: orgId,
        employee_id: employeeId,
        fecha: '2026-08-03',
        ingreso: '2026-08-03T07:00:00-05:00',
        salida_almuerzo: '2026-08-03T12:00:00-05:00',
        regreso_almuerzo: '2026-08-03T13:00:00-05:00',
        salida: '2026-08-03T16:00:00-05:00',
      });

      const resultados = await cerrarPeriodo(clienteOwner, orgId, 8, 2026, owner.id);
      // Con la tarifa vieja (10000) el total sería 220000 (ver la primera
      // prueba de este archivo, mismo fixture); con la más reciente
      // (20000, insertada después) es el doble.
      expect(resultados[0].resultado.valorPesos.total).toBe(440000);
    } finally {
      if (owner) await borrarUsuarioDePrueba(owner.id);
    }
  });
});
