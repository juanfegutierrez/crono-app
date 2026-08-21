import { describe, it, expect, afterEach } from 'vitest';
import { crearBaseDePrueba } from './helpers';
import type { PGlite } from '@electric-sql/pglite';

let db: PGlite;

afterEach(async () => {
  await db?.close();
});

describe('harness de pruebas', () => {
  it('aplica las migraciones y la extensión pgcrypto queda disponible', async () => {
    db = await crearBaseDePrueba();
    const resultado = await db.query<{ uuid: string }>('select gen_random_uuid() as uuid');
    expect(resultado.rows[0].uuid).toMatch(/^[0-9a-f-]{36}$/);
  });
});
