import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio, crearUsuario } from './helpers';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;
afterEach(async () => {
  await db?.close();
});

describe('organizations, employees, memberships', () => {
  it('crea una organización, un empleado y una membresía enlazados correctamente', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const userId = await crearUsuario(db);

    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Clínica de prueba') returning id`
    );
    const orgId = org.rows[0].id;

    const empleado = await db.query<{ id: string }>(
      `insert into employees (org_id, nombre) values ($1, 'Carolina Villa') returning id`,
      [orgId]
    );

    await db.query(
      `insert into memberships (user_id, org_id, rol, employee_id) values ($1, $2, 'empleado', $3)`,
      [userId, orgId, empleado.rows[0].id]
    );

    const membresia = await db.query<{ rol: string }>(
      `select rol from memberships where user_id = $1 and org_id = $2`,
      [userId, orgId]
    );
    expect(membresia.rows[0]).toEqual({ rol: 'empleado' });
  });

  it('rechaza un empleado con org_id inexistente', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    await expect(
      db.query(`insert into employees (org_id, nombre) values (gen_random_uuid(), 'Fantasma')`)
    ).rejects.toThrow();
  });

  it('rechaza un rol de membresía fuera de owner/admin/empleado', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const userId = await crearUsuario(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    await expect(
      db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'superadmin')`, [
        userId,
        org.rows[0].id,
      ])
    ).rejects.toThrow();
  });

  it('rechaza una segunda membresía del mismo usuario en la misma organización', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const userId = await crearUsuario(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    const orgId = org.rows[0].id;
    await db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'owner')`, [
      userId,
      orgId,
    ]);
    await expect(
      db.query(`insert into memberships (user_id, org_id, rol) values ($1, $2, 'admin')`, [
        userId,
        orgId,
      ])
    ).rejects.toThrow();
  });
});
