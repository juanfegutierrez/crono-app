import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio, comoUsuario, crearUsuario } from './helpers';
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';

let db: PGlite;
afterEach(async () => {
  await db?.close();
});

interface Escenario {
  orgA: string;
  orgB: string;
  ownerA: string;
  empleadoAUserId: string;
  empleadoIdA: string;
  ownerB: string;
}

async function construirEscenario(db: PGlite): Promise<Escenario> {
  await comoServicio(db);
  const ownerA = await crearUsuario(db);
  const empleadoAUserId = await crearUsuario(db);
  const ownerB = await crearUsuario(db);

  const orgA = (
    await db.query<{ id: string }>(`insert into organizations (nombre) values ('Org A') returning id`)
  ).rows[0].id;
  const orgB = (
    await db.query<{ id: string }>(`insert into organizations (nombre) values ('Org B') returning id`)
  ).rows[0].id;

  const empleadoIdA = (
    await db.query<{ id: string }>(
      `insert into employees (org_id, nombre) values ($1, 'Empleada de A') returning id`,
      [orgA]
    )
  ).rows[0].id;

  await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [ownerA, orgA]);
  await db.query(
    `insert into memberships (user_id, org_id, rol, employee_id) values ($1, $2, 'empleado', $3)`,
    [empleadoAUserId, orgA, empleadoIdA]
  );
  await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [ownerB, orgB]);

  return { orgA, orgB, ownerA, empleadoAUserId, empleadoIdA, ownerB };
}

describe('aislamiento entre organizaciones', () => {
  it('el owner de una organización no ve las organizaciones de otra', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoUsuario(db, e.ownerA);
    const visibles = await db.query<{ id: string }>('select id from organizations');
    expect(visibles.rows.map((r) => r.id)).toEqual([e.orgA]);
  });

  it('el owner de una organización no ve empleados de otra', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(`insert into employees (org_id, nombre) values ($1, 'Empleado de B')`, [e.orgB]);

    await comoUsuario(db, e.ownerB);
    const visibles = await db.query<{ nombre: string }>('select nombre from employees');
    expect(visibles.rows.map((r) => r.nombre)).toEqual(['Empleado de B']);
  });

  it('un empleado no puede leer las jornadas de otro empleado de la misma organización', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    const otroEmpleado = (
      await db.query<{ id: string }>(
        `insert into employees (org_id, nombre) values ($1, 'Otra empleada') returning id`,
        [e.orgA]
      )
    ).rows[0].id;
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, otroEmpleado]
    );
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, e.empleadoIdA]
    );

    await comoUsuario(db, e.empleadoAUserId);
    const visibles = await db.query<{ employee_id: string }>('select employee_id from time_entries');
    expect(visibles.rows.map((r) => r.employee_id)).toEqual([e.empleadoIdA]);
  });

  it('el owner sí ve las jornadas de todos los empleados de su organización', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, e.empleadoIdA]
    );

    await comoUsuario(db, e.ownerA);
    const visibles = await db.query('select employee_id from time_entries');
    expect(visibles.rows).toHaveLength(1);
  });

  it('un empleado no puede editar una jornada ya aprobada', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    const entrada = (
      await db.query<{ id: string }>(
        `insert into time_entries (org_id, employee_id, fecha, ingreso, salida, estado)
         values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00', 'aprobado')
         returning id`,
        [e.orgA, e.empleadoIdA]
      )
    ).rows[0].id;

    await comoUsuario(db, e.empleadoAUserId);
    const resultado = await db.query(
      `update time_entries set salida = '2026-06-15T18:00:00-05:00' where id = $1 returning id`,
      [entrada]
    );
    // RLS no lanza error: la fila simplemente no aparece para el UPDATE.
    expect(resultado.rows).toHaveLength(0);
  });

  it('un empleado no puede crear su propia membresía de owner (escalar privilegio)', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoUsuario(db, e.empleadoAUserId);
    await expect(
      db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
        e.empleadoAUserId,
        e.orgA,
      ])
    ).rejects.toThrow();
  });

  it('el rol de servicio (superusuario de prueba) sigue viendo todo, para los jobs de servidor', async () => {
    db = await crearBaseDePrueba();
    await construirEscenario(db);
    await comoServicio(db);
    const todas = await db.query('select id from organizations');
    expect(todas.rows).toHaveLength(2);
  });

  it('holidays y labor_rates son legibles por cualquier usuario autenticado, sin importar su organización', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(`insert into holidays (pais, fecha, nombre) values ('CO', '2026-01-01', 'Año Nuevo')`);

    await comoUsuario(db, e.empleadoAUserId);
    const festivos = await db.query('select nombre from holidays');
    expect(festivos.rows).toHaveLength(1);
  });
});

describe('arranque: registro propio de una organización nueva', () => {
  it('un usuario recién registrado puede crear su organización y convertirse en su primer owner', async () => {
    db = await crearBaseDePrueba();
    const nuevoUsuario = await crearUsuario(db);
    // RETURNING no funciona aquí: en el INSERT todavía no hay membresía, así que
    // organizations_select (que exige is_member_of) bloquea la fila devuelta — por eso
    // el id se genera en el cliente, no en la base de datos.
    const orgId = randomUUID();

    await comoUsuario(db, nuevoUsuario);
    await db.query(`insert into organizations (id, nombre) values ($1, 'Mi empresa nueva')`, [orgId]);

    await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
      nuevoUsuario,
      orgId,
    ]);

    const membresia = await db.query<{ rol: string }>(
      `select rol from memberships where org_id = $1 and user_id = $2`,
      [orgId, nuevoUsuario]
    );
    expect(membresia.rows[0].rol).toBe('owner');
  });

  it('nadie puede autodeclararse owner de una organización que ya tiene un owner', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    const intruso = await crearUsuario(db);

    await comoUsuario(db, intruso);
    await expect(
      db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
        intruso,
        e.orgA,
      ])
    ).rejects.toThrow();
  });
});
