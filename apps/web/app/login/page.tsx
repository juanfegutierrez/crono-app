'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { crearClienteNavegador } from '@/lib/supabase/client';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function iniciarSesion(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    const cliente = crearClienteNavegador();
    const { error: authError } = await cliente.auth.signInWithPassword({ email, password });
    if (authError) {
      setError(authError.message);
      return;
    }
    router.push('/dashboard');
    router.refresh();
  }

  return (
    <main>
      <h1>Iniciar sesión</h1>
      <form onSubmit={iniciarSesion}>
        <label>
          Correo
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <button type="submit">Entrar</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <p>
        <a href="/olvide-contrasena">¿Olvidaste tu contraseña?</a>
      </p>
    </main>
  );
}
