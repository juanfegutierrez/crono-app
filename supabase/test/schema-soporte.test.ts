import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio } from './helpers';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;
afterEach(async () => {
  await db?.close();
});

describe('audit_log, holidays, labor_rates, subscriptions', () => {
  it('registra una entrada de bitácora con antes/después en JSON', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    await db.query(
      `insert into audit_log (org_id, entidad, entidad_id, antes, despues)
       values ($1, 'time_entries', gen_random_uuid(), '{"salida":"16:00"}'::jsonb, '{"salida":"18:00"}'::jsonb)`,
      [org.rows[0].id]
    );
    const filas = await db.query<{ entidad: string }>('select entidad from audit_log');
    expect(filas.rows[0].entidad).toBe('time_entries');
  });

  it('rechaza dos festivos con la misma fecha y país', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    await db.query(`insert into holidays (pais, fecha, nombre) values ('CO', '2026-01-01', 'Año Nuevo')`);
    await expect(
      db.query(`insert into holidays (pais, fecha, nombre) values ('CO', '2026-01-01', 'Duplicado')`)
    ).rejects.toThrow();
  });

  it('guarda una tasa laboral con precisión de 4 decimales', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    await db.query(
      `insert into labor_rates (pais, vigente_desde, hora_nocturna_inicio, hora_nocturna_fin,
         recargo_nocturno_pct, extra_diurna_pct, extra_nocturna_pct, recargo_dominical_festivo_pct,
         extra_dominical_diurna_pct, extra_dominical_nocturna_pct, recargo_nocturno_dominical_pct,
         horas_semana_legal)
       values ('CO', '2026-07-15', '19:00', '06:00', 0.35, 0.25, 0.75, 0.90, 1.15, 1.65, 1.25, 42)`
    );
    const fila = await db.query<{ recargo_nocturno_pct: string }>(
      `select recargo_nocturno_pct from labor_rates`
    );
    expect(Number(fila.rows[0].recargo_nocturno_pct)).toBe(0.35);
  });

  it('rechaza una segunda suscripción para la misma organización', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const org = await db.query<{ id: string }>(
      `insert into organizations (nombre) values ('Org') returning id`
    );
    const orgId = org.rows[0].id;
    await db.query(`insert into subscriptions (org_id) values ($1)`, [orgId]);
    await expect(db.query(`insert into subscriptions (org_id) values ($1)`, [orgId])).rejects.toThrow();
  });
});
