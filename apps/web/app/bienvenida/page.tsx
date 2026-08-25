'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { fechaHoyColombia, horaColombia } from '@/lib/colombia-fecha';
import { crearClienteNavegador } from '@/lib/supabase/client';

interface Membresia {
  org_id: string;
  rol: string;
  organizations: { nombre: string } | null;
}

interface Fichaje {
  id: string;
  fecha: string;
  ingreso: string | null;
  salida_almuerzo: string | null;
  regreso_almuerzo: string | null;
  salida: string | null;
}

type TipoMarca = 'ingreso' | 'salida_almuerzo' | 'regreso_almuerzo' | 'salida';

export default function BienvenidaPage() {
  const router = useRouter();
  const [membresias, setMembresias] = useState<Membresia[] | null>(null);
  const [fichajeHoy, setFichajeHoy] = useState<Fichaje | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marcando, setMarcando] = useState(false);

  const orgId = membresias?.[0]?.org_id;

  async function cargarFichajeHoy(orgIdActual: string) {
    const hoy = fechaHoyColombia();
    const [anio, mes] = hoy.split('-').map(Number);
    const respuesta = await fetch(`/api/time-entries?orgId=${orgIdActual}&mes=${mes}&anio=${anio}`);
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      setError(datos?.error ?? 'No se pudo consultar el fichaje de hoy');
      return;
    }
    const filas: Fichaje[] = datos?.entries ?? [];
    setFichajeHoy(filas.find((f) => f.fecha === hoy) ?? null);
  }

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
      if (lista[0]?.org_id) {
        await cargarFichajeHoy(lista[0].org_id);
      }
    }
    cargarMe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  async function marcar(tipo: TipoMarca) {
    if (!orgId) return;
    setError(null);
    setMarcando(true);
    try {
      const respuesta = await fetch('/api/time-entries/marcar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orgId, tipo }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo marcar la jornada');
        return;
      }
      setFichajeHoy(datos);
    } finally {
      setMarcando(false);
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
      <h1>¡Listo!</h1>
      <button onClick={cerrarSesion}>Cerrar sesión</button>
      {error && <p role="alert">{error}</p>}
      {membresias && (
        <p>
          Ya tienes acceso a{' '}
          {membresias
            .map((m) => m.organizations?.nombre)
            .filter(Boolean)
            .join(', ')}
          .
        </p>
      )}
      {orgId && (
        <section>
          <h2>Jornada de hoy</h2>
          <p>Ingreso: {horaColombia(fichajeHoy?.ingreso)}</p>
          <p>Salida a almuerzo: {horaColombia(fichajeHoy?.salida_almuerzo)}</p>
          <p>Regreso de almuerzo: {horaColombia(fichajeHoy?.regreso_almuerzo)}</p>
          <p>Salida: {horaColombia(fichajeHoy?.salida)}</p>
          <button onClick={() => marcar('ingreso')} disabled={marcando || !!fichajeHoy?.ingreso}>
            Marcar ingreso
          </button>
          <button
            onClick={() => marcar('salida_almuerzo')}
            disabled={
              marcando ||
              !fichajeHoy?.ingreso ||
              !!fichajeHoy?.salida_almuerzo ||
              !!fichajeHoy?.salida
            }
          >
            Marcar salida a almuerzo
          </button>
          <button
            onClick={() => marcar('regreso_almuerzo')}
            disabled={marcando || !fichajeHoy?.salida_almuerzo || !!fichajeHoy?.regreso_almuerzo}
          >
            Marcar regreso de almuerzo
          </button>
          <button
            onClick={() => marcar('salida')}
            disabled={
              marcando ||
              !fichajeHoy?.ingreso ||
              !!fichajeHoy?.salida ||
              (!!fichajeHoy?.salida_almuerzo && !fichajeHoy?.regreso_almuerzo)
            }
          >
            Marcar salida
          </button>
        </section>
      )}
    </main>
  );
}
