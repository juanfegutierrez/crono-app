'use client';

import { useState } from 'react';
import { crearClienteNavegador } from '@/lib/supabase/client';

export default function OlvideContrasenaPage() {
  const [email, setEmail] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function pedirEnlace(evento: React.FormEvent) {
    evento.preventDefault();
    setEnviando(true);
    try {
      const cliente = crearClienteNavegador();
      const { error } = await cliente.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/restablecer-contrasena`,
      });
      // Nunca se revela si el correo existe o no — mismo mensaje siempre,
      // para no dejar enumerar cuentas reales a través de este formulario.
      if (error) {
        console.error('Error solicitando el enlace de recuperación:', error);
      }
      setEnviado(true);
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <main>
        <h1>Revisa tu correo</h1>
        <p>Si {email} tiene una cuenta, te llegará un enlace para poner una contraseña nueva.</p>
      </main>
    );
  }

  return (
    <main>
      <h1>¿Olvidaste tu contraseña?</h1>
      <form onSubmit={pedirEnlace}>
        <label>
          Correo
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <button type="submit" disabled={enviando}>
          {enviando ? 'Enviando…' : 'Enviar enlace'}
        </button>
      </form>
    </main>
  );
}
