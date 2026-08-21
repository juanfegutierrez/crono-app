import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio } from './helpers';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;
afterEach(async () => {
  await db?.close();
});

async function crearOrgYEmpleado(db: PGlite) {
  const org = await db.query<{ id: string }>(
    `insert into organizations (nombre) values ('Org') returning id`
  );
  const empleado = await db.query<{ id: string }>(
    `insert into employees (org_id, nombre) values ($1, 'Empleada') returning id`,
    [org.rows[0].id]
  );
  return { orgId: org.rows[0].id, employeeId: empleado.rows[0].id };
}

describe('work_policies, time_entries, periods, period_summaries', () => {
  it('crea una política laboral, una jornada, un periodo y su resumen encadenados', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const { orgId, employeeId } = await crearOrgYEmpleado(db);

    await db.query(
      `insert into work_policies (org_id, vigente_desde, dias_semana, valor_hora_ordinaria)
       values ($1, '2026-01-01', 6, 10000)`,
      [orgId]
    );

    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [orgId, employeeId]
    );

    const periodo = await db.query<{ id: string }>(
      `insert into periods (org_id, mes, anio) values ($1, 6, 2026) returning id`,
      [orgId]
    );

    await db.query(
      `insert into period_summaries (org_id, employee_id, period_id, cuota_horas, minutos, valor_pesos)
       values ($1, $2, $3, 176.00, '{}'::jsonb, '{}'::jsonb)`,
      [orgId, employeeId, periodo.rows[0].id]
    );

    const resumen = await db.query<{ cuota_horas: string }>(
      `select cuota_horas from period_summaries where employee_id = $1`,
      [employeeId]
    );
    expect(resumen.rows[0].cuota_horas).toBe('176.00');
  });

  it('rechaza dos jornadas del mismo empleado en la misma fecha', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const { orgId, employeeId } = await crearOrgYEmpleado(db);
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [orgId, employeeId]
    );
    await expect(
      db.query(
        `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
         values ($1, $2, '2026-06-15', '2026-06-15T08:00:00-05:00', '2026-06-15T16:00:00-05:00')`,
        [orgId, employeeId]
      )
    ).rejects.toThrow();
  });

  it('rechaza un mes fuera de 1-12 en periods', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    await expect(
      db.query(`insert into periods (org_id, mes, anio) values ($1, 13, 2026)`, [org.rows[0].id])
    ).rejects.toThrow();
  });

  it('rechaza un periodo duplicado (misma org, mes y año)', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    const orgId = org.rows[0].id;
    await db.query(`insert into periods (org_id, mes, anio) values ($1, 6, 2026)`, [orgId]);
    await expect(
      db.query(`insert into periods (org_id, mes, anio) values ($1, 6, 2026)`, [orgId])
    ).rejects.toThrow();
  });

  it('rechaza un estado de time_entries fuera de borrador/enviado/aprobado', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const { orgId, employeeId } = await crearOrgYEmpleado(db);
    await expect(
      db.query(
        `insert into time_entries (org_id, employee_id, fecha, ingreso, salida, estado)
         values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00', 'archivado')`,
        [orgId, employeeId]
      )
    ).rejects.toThrow();
  });
});
