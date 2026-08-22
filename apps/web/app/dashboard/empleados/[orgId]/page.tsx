'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

interface Empleado {
  id: string;
  nombre: string;
  email: string | null;
  activo: boolean;
}

export default function EmpleadosPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;
  const [empleados, setEmpleados] = useState<Empleado[] | null>(null);
  const [email, setEmail] = useState('');
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function cargarEmpleados() {
    const respuesta = await fetch(`/api/employees?orgId=${orgId}`);
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      setError(datos?.error ?? 'No se pudo cargar la lista de empleados');
      return;
    }
    setEmpleados(datos?.employees ?? []);
  }

  useEffect(() => {
    cargarEmpleados();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  async function invitarEmpleado(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      const respuesta = await fetch('/api/employees/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, nombre, orgId }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'Error al invitar al empleado');
        return;
      }
      setEmail('');
      setNombre('');
      await cargarEmpleados();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main>
      <h1>Empleados</h1>
      {error && <p role="alert">{error}</p>}
      <ul>
        {empleados?.map((e) => (
          <li key={e.id}>
            {e.nombre} — {e.email} {e.activo ? '' : '(inactivo)'}
          </li>
        ))}
      </ul>
      <form onSubmit={invitarEmpleado}>
        <label>
          Nombre
          <input value={nombre} onChange={(ev) => setNombre(ev.target.value)} required />
        </label>
        <label>
          Correo
          <input
            type="email"
            value={email}
            onChange={(ev) => setEmail(ev.target.value)}
            required
          />
        </label>
        <button type="submit" disabled={enviando}>
          {enviando ? 'Invitando…' : 'Invitar empleado'}
        </button>
      </form>
    </main>
  );
}
