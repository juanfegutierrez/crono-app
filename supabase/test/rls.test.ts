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
    await db.query(
      `insert into labor_rates (pais, vigente_desde, hora_nocturna_inicio, hora_nocturna_fin,
         recargo_nocturno_pct, extra_diurna_pct, extra_nocturna_pct, recargo_dominical_festivo_pct,
         extra_dominical_diurna_pct, extra_dominical_nocturna_pct, recargo_nocturno_dominical_pct,
         horas_semana_legal)
       values ('CO', '2026-07-15', '19:00', '06:00', 0.35, 0.25, 0.75, 0.90, 1.15, 1.65, 1.25, 42)`
    );

    await comoUsuario(db, e.empleadoAUserId);
    const festivos = await db.query('select nombre from holidays');
    expect(festivos.rows).toHaveLength(1);
    const tasas = await db.query('select pais from labor_rates');
    expect(tasas.rows).toHaveLength(1);
  });

  it('work_policies de una organización no son visibles para el owner de otra', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(
      `insert into work_policies (org_id, vigente_desde, dias_semana, valor_hora_ordinaria)
       values ($1, '2026-01-01', 6, 10000)`,
      [e.orgA]
    );

    await comoUsuario(db, e.ownerB);
    expect((await db.query('select id from work_policies')).rows).toHaveLength(0);

    await comoUsuario(db, e.ownerA);
    expect((await db.query('select id from work_policies')).rows).toHaveLength(1);
  });

  it('periods de una organización no son visibles para el owner de otra', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(`insert into periods (org_id, mes, anio) values ($1, 6, 2026)`, [e.orgA]);

    await comoUsuario(db, e.ownerB);
    expect((await db.query('select id from periods')).rows).toHaveLength(0);

    await comoUsuario(db, e.ownerA);
    expect((await db.query('select id from periods')).rows).toHaveLength(1);
  });

  it('subscriptions de una organización no son visibles para el owner de otra', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(`insert into subscriptions (org_id) values ($1)`, [e.orgA]);

    await comoUsuario(db, e.ownerB);
    expect((await db.query('select id from subscriptions')).rows).toHaveLength(0);

    await comoUsuario(db, e.ownerA);
    expect((await db.query('select id from subscriptions')).rows).toHaveLength(1);
  });

  it('period_summaries: aislado entre organizaciones, y el owner sí puede escribirlo (cierre de periodo)', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    const periodoA = (
      await db.query<{ id: string }>(
        `insert into periods (org_id, mes, anio) values ($1, 6, 2026) returning id`,
        [e.orgA]
      )
    ).rows[0].id;
    await db.query(
      `insert into period_summaries (org_id, employee_id, period_id, cuota_horas, minutos, valor_pesos)
       values ($1, $2, $3, 190, '{"ordinarias":11400}'::jsonb, '{"total":1900000}'::jsonb)`,
      [e.orgA, e.empleadoIdA, periodoA]
    );

    await comoUsuario(db, e.ownerB);
    expect((await db.query('select id from period_summaries')).rows).toHaveLength(0);

    // El owner de A puede crear un resumen de periodo sin recurrir al service_role.
    await comoUsuario(db, e.ownerA);
    const otroPeriodo = await db.query<{ id: string }>(
      `insert into periods (org_id, mes, anio) values ($1, 7, 2026) returning id`,
      [e.orgA]
    );
    const insertado = await db.query<{ id: string }>(
      `insert into period_summaries (org_id, employee_id, period_id, cuota_horas, minutos, valor_pesos)
       values ($1, $2, $3, 190, '{"ordinarias":11400}'::jsonb, '{"total":1900000}'::jsonb)
       returning id`,
      [e.orgA, e.empleadoIdA, otroPeriodo.rows[0].id]
    );
    expect(insertado.rows).toHaveLength(1);
  });

  it('audit_log: aislado entre organizaciones, y cualquier miembro puede escribir una entrada a su nombre', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(
      `insert into audit_log (org_id, entidad, entidad_id, despues)
       values ($1, 'time_entries', gen_random_uuid(), '{"salida":"18:00"}'::jsonb)`,
      [e.orgA]
    );

    await comoUsuario(db, e.ownerB);
    expect((await db.query('select id from audit_log')).rows).toHaveLength(0);

    // Cualquier miembro puede registrar bitácora, pero solo a su propio nombre.
    await comoUsuario(db, e.empleadoAUserId);
    await db.query(
      `insert into audit_log (org_id, entidad, entidad_id, despues, actor)
       values ($1, 'time_entries', gen_random_uuid(), '{"salida":"18:00"}'::jsonb, $2)`,
      [e.orgA, e.empleadoAUserId]
    );
    await expect(
      db.query(
        `insert into audit_log (org_id, entidad, entidad_id, despues, actor)
         values ($1, 'time_entries', gen_random_uuid(), '{"salida":"18:00"}'::jsonb, $2)`,
        [e.orgA, e.ownerA]
      )
    ).rejects.toThrow();

    await comoServicio(db);
    expect((await db.query('select id from audit_log')).rows).toHaveLength(2);
  });
});

describe('flujo de aprobación de jornadas', () => {
  it('un empleado no puede insertar una jornada ya aprobada (saltarse la aprobación)', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);

    await comoUsuario(db, e.empleadoAUserId);
    await expect(
      db.query(
        `insert into time_entries (org_id, employee_id, fecha, ingreso, salida, estado)
         values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00', 'aprobado')`,
        [e.orgA, e.empleadoIdA]
      )
    ).rejects.toThrow();

    // La misma jornada en borrador sí entra.
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, e.empleadoIdA]
    );
    await comoServicio(db);
    const filas = await db.query<{ estado: string }>('select estado from time_entries');
    expect(filas.rows.map((r) => r.estado)).toEqual(['borrador']);
  });

  it('un empleado puede enviar su propia jornada de borrador a enviado, pero no aprobarla', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);

    await comoUsuario(db, e.empleadoAUserId);
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, e.empleadoIdA]
    );

    const enviada = await db.query<{ id: string }>(
      `update time_entries set estado = 'enviado' where employee_id = $1 returning id`,
      [e.empleadoIdA]
    );
    expect(enviada.rows).toHaveLength(1);

    // No puede autoaprobarse: ya está en 'enviado', fuera de su alcance de edición.
    const aprobada = await db.query(
      `update time_entries set estado = 'aprobado' where employee_id = $1 returning id`,
      [e.empleadoIdA]
    );
    expect(aprobada.rows).toHaveLength(0);

    // El owner sí aprueba.
    await comoUsuario(db, e.ownerA);
    const porOwner = await db.query(
      `update time_entries set estado = 'aprobado' where employee_id = $1 returning id`,
      [e.empleadoIdA]
    );
    expect(porOwner.rows).toHaveLength(1);
  });

  it('un empleado no puede saltar de borrador directo a aprobado', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);

    await comoUsuario(db, e.empleadoAUserId);
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, e.empleadoIdA]
    );
    await expect(
      db.query(`update time_entries set estado = 'aprobado' where employee_id = $1`, [e.empleadoIdA])
    ).rejects.toThrow();
  });

  it('el owner puede borrar una jornada; el empleado no', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00')`,
      [e.orgA, e.empleadoIdA]
    );

    await comoUsuario(db, e.empleadoAUserId);
    expect(
      (await db.query(`delete from time_entries where employee_id = $1 returning id`, [e.empleadoIdA]))
        .rows
    ).toHaveLength(0);

    await comoUsuario(db, e.ownerA);
    expect(
      (await db.query(`delete from time_entries where employee_id = $1 returning id`, [e.empleadoIdA]))
        .rows
    ).toHaveLength(1);
  });
});

describe('empleados: alta y edición sí, borrado en duro no', () => {
  it('borrar un empleado no arrastra su historial aprobado: el DELETE no afecta ninguna fila', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);
    await comoServicio(db);
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida, estado)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00', 'aprobado')`,
      [e.orgA, e.empleadoIdA]
    );

    await comoUsuario(db, e.ownerA);
    const borrados = await db.query(`delete from employees where id = $1 returning id`, [e.empleadoIdA]);
    expect(borrados.rows).toHaveLength(0);

    await comoServicio(db);
    expect((await db.query('select id from employees')).rows).toHaveLength(1);
    expect((await db.query('select id from time_entries')).rows).toHaveLength(1);
  });

  it('el owner sigue pudiendo dar de alta y retirar empleados (ruta blanda)', async () => {
    db = await crearBaseDePrueba();
    const e = await construirEscenario(db);

    await comoUsuario(db, e.ownerA);
    const nuevo = await db.query<{ id: string }>(
      `insert into employees (org_id, nombre) values ($1, 'Nuevo') returning id`,
      [e.orgA]
    );
    expect(nuevo.rows).toHaveLength(1);

    const retirado = await db.query(
      `update employees set activo = false, fecha_retiro = '2026-06-30' where id = $1 returning id`,
      [nuevo.rows[0].id]
    );
    expect(retirado.rows).toHaveLength(1);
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

  it('un extraño no puede adueñarse de una organización abandonada (sin miembros) que no creó', async () => {
    db = await crearBaseDePrueba();
    const fundador = await crearUsuario(db);
    const intruso = await crearUsuario(db);
    const orgId = randomUUID();

    // El fundador crea su organización y se vuelve su primer owner.
    await comoUsuario(db, fundador);
    await db.query(`insert into organizations (id, nombre) values ($1, 'Empresa con historia')`, [orgId]);
    await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
      fundador,
      orgId,
    ]);

    // Con el tiempo la organización acumula nómina y el último owner se va:
    // queda "abandonada" — cero membresías, pero con todo su historial intacto.
    await comoServicio(db);
    const empleadoId = (
      await db.query<{ id: string }>(
        `insert into employees (org_id, nombre) values ($1, 'Empleada') returning id`,
        [orgId]
      )
    ).rows[0].id;
    await db.query(
      `insert into time_entries (org_id, employee_id, fecha, ingreso, salida, estado)
       values ($1, $2, '2026-06-15', '2026-06-15T07:00:00-05:00', '2026-06-15T15:00:00-05:00', 'aprobado')`,
      [orgId, empleadoId]
    );
    await db.query(`delete from memberships where org_id = $1`, [orgId]);

    // Conocer el UUID no basta: quien no la creó no puede reclamarla.
    await comoUsuario(db, intruso);
    await expect(
      db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
        intruso,
        orgId,
      ])
    ).rejects.toThrow();

    // El fundador original sí puede volver a entrar.
    await comoUsuario(db, fundador);
    await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
      fundador,
      orgId,
    ]);
    const membresias = await db.query<{ user_id: string }>(
      `select user_id from memberships where org_id = $1`,
      [orgId]
    );
    expect(membresias.rows.map((r) => r.user_id)).toEqual([fundador]);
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
