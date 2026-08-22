import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { clienteDeServicio } from './helpers';

// La ruta real usa `cookies()` de `next/headers`, que depende del
// almacenamiento por-petición que arma el runtime de Next para peticiones
// servidas de verdad. Fuera de ese contexto (aquí, bajo vitest) no existe
// tal almacenamiento, así que se sustituye por un jar de cookies en
// memoria — el mismo patrón ya usado en `employees-invite-route.test.ts`.
let cookieJar: { name: string; value: string }[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    set: (name: string, value: string) => {
      cookieJar = [...cookieJar.filter((c) => c.name !== name), { name, value }];
    },
  }),
}));

const { GET } = await import('../app/auth/confirm/route');

function peticionConfirmar(params: Record<string, string>): Request {
  const url = new URL('http://localhost/auth/confirm');
  Object.entries(params).forEach(([clave, valor]) => url.searchParams.set(clave, valor));
  return new Request(url);
}

describe('GET /auth/confirm', () => {
  it('un token de invitación válido activa la sesión y redirige a /aceptar-invitacion', async () => {
    cookieJar = [];
    const admin = clienteDeServicio();
    const email = `invitado-${randomUUID()}@crono-test.local`;
    let userId: string | undefined;
    try {
      // generateLink crea el token sin enviar el correo real — el envío
      // real ya se verifica a mano en la Task 4.
      const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email });
      expect(error).toBeNull();
      userId = data.user?.id;
      expect(data.properties?.hashed_token).toBeDefined();

      const response = await GET(
        peticionConfirmar({ token_hash: data.properties!.hashed_token, type: 'invite' })
      );

      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toContain('/aceptar-invitacion');
      expect(cookieJar.length).toBeGreaterThan(0);
    } finally {
      if (userId) await admin.auth.admin.deleteUser(userId);
    }
  });

  it('un token inválido redirige a /auth/confirm-error sin crear sesión', async () => {
    cookieJar = [];

    const response = await GET(
      peticionConfirmar({ token_hash: 'no-existe-de-verdad', type: 'invite' })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/auth/confirm-error');
    expect(cookieJar.length).toBe(0);
  });

  it('sin token_hash redirige a /auth/confirm-error', async () => {
    cookieJar = [];

    const response = await GET(peticionConfirmar({ type: 'invite' }));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/auth/confirm-error');
  });
});
