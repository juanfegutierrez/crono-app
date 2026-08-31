'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { crearClienteNavegador } from '@/lib/supabase/client';

interface Membresia {
  org_id: string;
  rol: string;
  organizations: { nombre: string } | null;
}

export default function DashboardPage() {
  const router = useRouter();
  const [membresias, setMembresias] = useState<Membresia[] | null>(null);
  const [nombreNuevaOrg, setNombreNuevaOrg] = useState('');
  const [salarioMensual, setSalarioMensual] = useState('');
  const [diasSemana, setDiasSemana] = useState('6');
  const [descuentoAlmuerzo, setDescuentoAlmuerzo] = useState(true);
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
    // Cero membresías es una cuenta recién creada (p. ej. por la primera vez
    // que se aprovisiona un dueño a mano en Supabase): déjala aquí para que
    // cree su primera organización, en vez de mandarla a /bienvenida, que es
    // para empleados y no tiene ninguna salida si no hay ninguna membresía.
    const esGestor = lista.length === 0 || lista.some((m) => m.rol === 'owner' || m.rol === 'admin');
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
        body: JSON.stringify({
          nombre: nombreNuevaOrg,
          salarioMensual: Number(salarioMensual),
          diasSemana: Number(diasSemana),
          descuentoAlmuerzo,
        }),
      });
      if (!respuesta.ok) {
        // La respuesta puede no ser JSON (una página de error 500 de Next,
        // por ejemplo), así que el parseo no puede quedar sin proteger.
        const datos = await respuesta.json().catch(() => null);
        setError(datos?.error ?? 'Error al crear la organización');
        return;
      }
      setNombreNuevaOrg('');
      setSalarioMensual('');
      setDiasSemana('6');
      setDescuentoAlmuerzo(true);
      await cargarMe();
    } finally {
      setEnviando(false);
    }
  }

  async function cerrarSesion() {
    const cliente = crearClienteNavegador();
    const { error } = await cliente.auth.signOut();
    if (error) {
      console.error('Error al cerrar sesión:', error);
    }
    router.push('/login');
    router.refresh();
  }

  return (
    <main>
      <h1>Mis organizaciones</h1>
      <button onClick={cerrarSesion}>Cerrar sesión</button>
      {error && <p role="alert">{error}</p>}
      <ul>
        {membresias?.map((m) => (
          <li key={m.org_id}>
            {m.organizations?.nombre} — {m.rol}{' '}
            <a href={`/dashboard/empleados/${m.org_id}`}>Ver empleados</a>{' '}
            <a href={`/dashboard/periodos/${m.org_id}`}>Ver periodos</a>{' '}
            <a href={`/dashboard/configuracion/${m.org_id}`}>Configuración</a>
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
        <label>
          Salario mensual (pesos)
          <input
            type="number"
            min="1"
            value={salarioMensual}
            onChange={(e) => setSalarioMensual(e.target.value)}
            required
          />
        </label>
        <label>
          Días laborales por semana
          <input
            type="number"
            min="1"
            max="7"
            value={diasSemana}
            onChange={(e) => setDiasSemana(e.target.value)}
            required
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={descuentoAlmuerzo}
            onChange={(e) => setDescuentoAlmuerzo(e.target.checked)}
          />
          Descontar la hora de almuerzo
        </label>
        <button type="submit" disabled={enviando}>
          {enviando ? 'Creando…' : 'Crear organización'}
        </button>
      </form>
    </main>
  );
}
