'use client';

import { useEffect, useState } from 'react';

interface Membresia {
  org_id: string;
  rol: string;
  organizations: { nombre: string } | null;
}

export default function DashboardPage() {
  const [membresias, setMembresias] = useState<Membresia[] | null>(null);
  const [nombreNuevaOrg, setNombreNuevaOrg] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function cargarMe() {
    const respuesta = await fetch('/api/me');
    if (!respuesta.ok) {
      setError('No autenticado');
      return;
    }
    const datos = await respuesta.json();
    setMembresias(datos.memberships);
  }

  useEffect(() => {
    cargarMe();
  }, []);

  async function crearOrganizacion(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    const respuesta = await fetch('/api/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: nombreNuevaOrg }),
    });
    if (!respuesta.ok) {
      const datos = await respuesta.json();
      setError(datos.error ?? 'Error al crear la organización');
      return;
    }
    setNombreNuevaOrg('');
    await cargarMe();
  }

  return (
    <main>
      <h1>Mis organizaciones</h1>
      {error && <p role="alert">{error}</p>}
      <ul>
        {membresias?.map((m) => (
          <li key={m.org_id}>
            {m.organizations?.nombre} — {m.rol}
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
        <button type="submit">Crear organización</button>
      </form>
    </main>
  );
}
