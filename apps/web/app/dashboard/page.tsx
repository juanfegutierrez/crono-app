'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

interface Membresia {
  org_id: string;
  rol: string;
  organizations: { nombre: string } | null;
}

export default function DashboardPage() {
  const router = useRouter();
  const [membresias, setMembresias] = useState<Membresia[] | null>(null);
  const [nombreNuevaOrg, setNombreNuevaOrg] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function cargarMe() {
    const respuesta = await fetch('/api/me');
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      // No todo fallo aquí es de autenticación: /api/me también responde 400
      // si la consulta a la base falla. Se reporta lo que diga el servidor.
      setError(datos?.error ?? 'No se pudo consultar la sesión');
      return;
    }
    const lista: Membresia[] = datos?.memberships ?? [];
    const esGestor = lista.some((m) => m.rol === 'owner' || m.rol === 'admin');
    if (!esGestor) {
      router.push('/bienvenida');
      return;
    }
    setMembresias(lista);
  }

  useEffect(() => {
    cargarMe();
  }, []);

  async function crearOrganizacion(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      const respuesta = await fetch('/api/organizations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: nombreNuevaOrg }),
      });
      if (!respuesta.ok) {
        // La respuesta puede no ser JSON (una página de error 500 de Next,
        // por ejemplo), así que el parseo no puede quedar sin proteger.
        const datos = await respuesta.json().catch(() => null);
        setError(datos?.error ?? 'Error al crear la organización');
        return;
      }
      setNombreNuevaOrg('');
      await cargarMe();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main>
      <h1>Mis organizaciones</h1>
      {error && <p role="alert">{error}</p>}
      <ul>
        {membresias?.map((m) => (
          <li key={m.org_id}>
            {m.organizations?.nombre} — {m.rol}{' '}
            <a href={`/dashboard/empleados/${m.org_id}`}>Ver empleados</a>
          </li>
        ))}
      </ul>
      <form onSubmit={crearOrganizacion}>
        <label>
          Nombre de la nueva organización
          <input
            value={nombreNuevaOrg}
            onChange={(e) => setNombreNuevaOrg(e.target.value)}
            required
          />
        </label>
        <button type="submit" disabled={enviando}>
          {enviando ? 'Creando…' : 'Crear organización'}
        </button>
      </form>
    </main>
  );
}
