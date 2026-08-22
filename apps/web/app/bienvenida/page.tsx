'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

interface Membresia {
  org_id: string;
  rol: string;
  organizations: { nombre: string } | null;
}

export default function BienvenidaPage() {
  const router = useRouter();
  const [membresias, setMembresias] = useState<Membresia[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function cargarMe() {
      const respuesta = await fetch('/api/me');
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo consultar la sesión');
        return;
      }
      const lista: Membresia[] = datos?.memberships ?? [];
      const esGestor = lista.some((m) => m.rol === 'owner' || m.rol === 'admin');
      if (esGestor) {
        router.push('/dashboard');
        return;
      }
      setMembresias(lista);
    }
    cargarMe();
  }, [router]);

  return (
    <main>
      <h1>¡Listo!</h1>
      {error && <p role="alert">{error}</p>}
      {membresias && (
        <p>
          Ya tienes acceso a{' '}
          {membresias
            .map((m) => m.organizations?.nombre)
            .filter(Boolean)
            .join(', ')}
          . Pronto podrás fichar tu jornada aquí.
        </p>
      )}
    </main>
  );
}
