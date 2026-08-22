'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { crearClienteNavegador } from '@/lib/supabase/client';

export default function AceptarInvitacionPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enlaceInvalido, setEnlaceInvalido] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    async function abrirSesionDesdeElFragmento() {
      // El enlace del correo de invitación no llega aquí con `?token_hash=`:
      // apunta al endpoint `/auth/v1/verify` del propio Supabase, que verifica
      // el token en su servidor y luego redirige a esta página en flujo
      // implícito — el resultado viene en el *fragmento* de la URL
      // (`#access_token=…&refresh_token=…` si todo fue bien,
      // `#error=…&error_description=…` si el enlace expiró o ya se usó).
      // El fragmento nunca se envía al servidor, así que esta detección solo
      // puede hacerse en el navegador.
      const fragmento = new URLSearchParams(window.location.hash.slice(1));

      // URLSearchParams ya decodifica el porcentaje y los `+` como espacios,
      // que es como Supabase codifica el fragmento.
      const descripcionDeError = fragmento.get('error_description');
      const hayError = Boolean(
        fragmento.get('error') || fragmento.get('error_code') || descripcionDeError
      );
      if (hayError) {
        // Aquí no se manda a /login: no es que falte iniciar sesión, es que
        // el enlace de invitación ya no sirve. Mandarlo a /login le haría
        // creer que el problema es suyo y no le diría qué hacer.
        setEnlaceInvalido(true);
        setError(
          descripcionDeError ??
            'Este enlace de invitación ya no es válido. Pide una nueva invitación a quien te invitó.'
        );
        return;
      }

      const cliente = crearClienteNavegador();

      // `createBrowserClient` de @supabase/ssr fija `flowType: 'pkce'` sin
      // dejar sobrescribirlo, y auth-js rechaza a propósito un fragmento
      // implícito cuando el cliente está en PKCE ("Not a valid PKCE flow
      // url"). Es decir: su detección automática de sesión en la URL no sirve
      // para este flujo, y la sesión hay que establecerla a mano.
      const accessToken = fragmento.get('access_token');
      const refreshToken = fragmento.get('refresh_token');
      if (accessToken && refreshToken) {
        const { error: sesionError } = await cliente.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (sesionError) {
          setEnlaceInvalido(true);
          setError(sesionError.message);
          return;
        }
        // Sacar los tokens de la barra de direcciones (y del historial) en
        // cuanto ya están guardados en la cookie de sesión.
        window.history.replaceState(window.history.state, '', window.location.pathname);
      }

      const {
        data: { user },
      } = await cliente.auth.getUser();
      if (!user) {
        router.push('/login');
      }
    }
    abrirSesionDesdeElFragmento();
  }, [router]);

  async function ponerContrasena(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);

    if (password !== confirmacion) {
      setError('Las contraseñas no coinciden');
      return;
    }

    setEnviando(true);
    try {
      const cliente = crearClienteNavegador();
      const { error: authError } = await cliente.auth.updateUser({ password });
      if (authError) {
        setError(authError.message);
        return;
      }
      router.push('/bienvenida');
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  // Con un enlace muerto no tiene sentido mostrar el formulario: no hay
  // sesión con la que guardar ninguna contraseña.
  if (enlaceInvalido) {
    return (
      <main>
        <h1>Enlace no válido</h1>
        <p role="alert">{error}</p>
        <p>Pide una nueva invitación a quien te invitó.</p>
      </main>
    );
  }

  return (
    <main>
      <h1>Elige tu contraseña</h1>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={ponerContrasena}>
        <label>
          Contraseña
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <label>
          Confirmar contraseña
          <input
            type="password"
            value={confirmacion}
            onChange={(e) => setConfirmacion(e.target.value)}
            required
          />
        </label>
        <button type="submit" disabled={enviando}>
          {enviando ? 'Guardando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
