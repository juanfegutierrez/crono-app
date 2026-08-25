'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { crearClienteNavegador } from '@/lib/supabase/client';

export default function RestablecerContrasenaPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enlaceInvalido, setEnlaceInvalido] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    async function abrirSesionDesdeElFragmento() {
      // Mismo mecanismo que /aceptar-invitacion: el enlace de recuperación
      // de Supabase también llega con la sesión en el fragmento de la URL
      // (#access_token=…), nunca en un query param que el servidor pueda
      // leer, y el cliente está fijado en flujo PKCE, así que la detección
      // automática de @supabase/ssr no sirve aquí — hay que leerlo a mano.
      const fragmento = new URLSearchParams(window.location.hash.slice(1));

      const descripcionDeError = fragmento.get('error_description');
      const hayError = Boolean(
        fragmento.get('error') || fragmento.get('error_code') || descripcionDeError
      );
      if (hayError) {
        setEnlaceInvalido(true);
        setError(
          descripcionDeError ??
            'Este enlace ya no es válido. Pide uno nuevo desde "¿Olvidaste tu contraseña?".'
        );
        return;
      }

      const cliente = crearClienteNavegador();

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
      router.push('/dashboard');
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  if (enlaceInvalido) {
    return (
      <main>
        <h1>Enlace no válido</h1>
        <p role="alert">{error}</p>
        <p>
          <a href="/olvide-contrasena">Pide un enlace nuevo</a>.
        </p>
      </main>
    );
  }

  return (
    <main>
      <h1>Pon tu nueva contraseña</h1>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={ponerContrasena}>
        <label>
          Contraseña nueva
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
          {enviando ? 'Guardando…' : 'Guardar'}
        </button>
      </form>
    </main>
  );
}
