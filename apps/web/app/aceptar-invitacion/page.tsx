'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { crearClienteNavegador } from '@/lib/supabase/client';

export default function AceptarInvitacionPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    async function verificarSesion() {
      const cliente = crearClienteNavegador();
      const {
        data: { user },
      } = await cliente.auth.getUser();
      if (!user) {
        router.push('/login');
      }
    }
    verificarSesion();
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
