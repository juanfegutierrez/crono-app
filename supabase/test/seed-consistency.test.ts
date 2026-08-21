import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba, comoServicio } from './helpers';
import { TASAS_COLOMBIA, FESTIVOS_COLOMBIA_2026 } from '@crono/domain';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let db: PGlite;
afterEach(async () => {
  await db?.close();
});

describe('los datos sembrados coinciden exactamente con packages/domain', () => {
  it('labor_rates sembrada reproduce TASAS_COLOMBIA fila por fila', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const sql = readFileSync(path.resolve(__dirname, '../seed/labor_rates_co.sql'), 'utf-8');
    await db.exec(sql);

    const filas = await db.query<{
      vigente_desde: string;
      vigente_hasta: string | null;
      hora_nocturna_inicio: string;
      hora_nocturna_fin: string;
      recargo_nocturno_pct: number;
      extra_diurna_pct: number;
      extra_nocturna_pct: number;
      recargo_dominical_festivo_pct: number;
      extra_dominical_diurna_pct: number;
      extra_dominical_nocturna_pct: number;
      recargo_nocturno_dominical_pct: number;
      horas_semana_legal: number;
    }>(
      `select to_char(vigente_desde, 'YYYY-MM-DD') as vigente_desde,
              to_char(vigente_hasta, 'YYYY-MM-DD') as vigente_hasta,
              hora_nocturna_inicio, hora_nocturna_fin,
              recargo_nocturno_pct::float8, extra_diurna_pct::float8, extra_nocturna_pct::float8,
              recargo_dominical_festivo_pct::float8, extra_dominical_diurna_pct::float8,
              extra_dominical_nocturna_pct::float8, recargo_nocturno_dominical_pct::float8,
              horas_semana_legal::float8
       from labor_rates order by vigente_desde`
    );

    expect(filas.rows).toHaveLength(TASAS_COLOMBIA.length);
    TASAS_COLOMBIA.forEach((esperada, i) => {
      const real = filas.rows[i];
      expect(real.vigente_desde).toBe(esperada.vigenteDesde);
      expect(real.vigente_hasta).toBe(esperada.vigenteHasta);
      expect(real.hora_nocturna_inicio.slice(0, 5)).toBe(esperada.horaNocturnaInicio);
      expect(real.hora_nocturna_fin.slice(0, 5)).toBe(esperada.horaNocturnaFin);
      expect(real.recargo_nocturno_pct).toBeCloseTo(esperada.recargoNocturnoPct, 6);
      expect(real.extra_diurna_pct).toBeCloseTo(esperada.extraDiurnaPct, 6);
      expect(real.extra_nocturna_pct).toBeCloseTo(esperada.extraNocturnaPct, 6);
      expect(real.recargo_dominical_festivo_pct).toBeCloseTo(esperada.recargoDominicalFestivoPct, 6);
      expect(real.extra_dominical_diurna_pct).toBeCloseTo(esperada.extraDominicalDiurnaPct, 6);
      expect(real.extra_dominical_nocturna_pct).toBeCloseTo(esperada.extraDominicalNocturnaPct, 6);
      expect(real.recargo_nocturno_dominical_pct).toBeCloseTo(esperada.recargoNocturnoDominicalPct, 6);
      expect(real.horas_semana_legal).toBeCloseTo(esperada.horasSemanaLegal, 6);
    });
  });

  it('reaplicar los seeds es idempotente: no duplica filas', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const tasas = readFileSync(path.resolve(__dirname, '../seed/labor_rates_co.sql'), 'utf-8');
    const festivos = readFileSync(path.resolve(__dirname, '../seed/holidays_2026.sql'), 'utf-8');
    await db.exec(tasas);
    await db.exec(tasas);
    await db.exec(festivos);
    await db.exec(festivos);

    expect((await db.query('select id from labor_rates')).rows).toHaveLength(TASAS_COLOMBIA.length);
    expect((await db.query(`select fecha from holidays where pais = 'CO'`)).rows).toHaveLength(
      FESTIVOS_COLOMBIA_2026.length
    );
  });

  it('holidays sembrada reproduce FESTIVOS_COLOMBIA_2026 fila por fila', async () => {
    db = await crearBaseDePrueba();
    await comoServicio(db);
    const sql = readFileSync(path.resolve(__dirname, '../seed/holidays_2026.sql'), 'utf-8');
    await db.exec(sql);

    const filas = await db.query<{ fecha: string; nombre: string }>(
      `select to_char(fecha, 'YYYY-MM-DD') as fecha, nombre from holidays where pais = 'CO' order by fecha`
    );
    expect(filas.rows).toHaveLength(FESTIVOS_COLOMBIA_2026.length);
    FESTIVOS_COLOMBIA_2026.forEach((esperado, i) => {
      expect(filas.rows[i].fecha).toBe(esperado.fecha);
      expect(filas.rows[i].nombre).toBe(esperado.nombre);
    });
  });
});
