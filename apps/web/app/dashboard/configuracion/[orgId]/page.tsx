'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

interface Politica {
  vigente_desde: string;
  dias_semana: number;
  descuento_almuerzo: boolean;
  valor_hora_ordinaria: number;
}

export default function ConfiguracionPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;

  const [politica, setPolitica] = useState<Politica | null>(null);
  const [salarioMensual, setSalarioMensual] = useState('');
  const [diasSemana, setDiasSemana] = useState('6');
  const [descuentoAlmuerzo, setDescuentoAlmuerzo] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function cargarPolitica() {
    setError(null);
    const respuesta = await fetch(`/api/organizations/work-policy?orgId=${orgId}`);
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      setError(datos?.error ?? 'No se pudo cargar la política laboral');
      return;
    }
    setPolitica(datos?.politica ?? null);
    if (datos?.politica) {
      setDiasSemana(String(datos.politica.dias_semana));
      setDescuentoAlmuerzo(datos.politica.descuento_almuerzo);
    }
  }

  useEffect(() => {
    cargarPolitica();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  async function guardarPolitica(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    setMensaje(null);
    setGuardando(true);
    try {
      const respuesta = await fetch('/api/organizations/work-policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgId,
          salarioMensual: Number(salarioMensual),
          diasSemana: Number(diasSemana),
          descuentoAlmuerzo,
        }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo guardar la política laboral');
        return;
      }
      setSalarioMensual('');
      setMensaje('Política laboral actualizada.');
      await cargarPolitica();
    } finally {
      setGuardando(false);
    }
  }

  return (
    <main>
      <h1>Configuración</h1>
      {error && <p role="alert">{error}</p>}
      {mensaje && <p>{mensaje}</p>}
      {politica && (
        <section>
          <h2>Política vigente desde {politica.vigente_desde}</h2>
          <p>Valor hora ordinaria: {politica.valor_hora_ordinaria}</p>
          <p>Días laborales por semana: {politica.dias_semana}</p>
          <p>Descuenta hora de almuerzo: {politica.descuento_almuerzo ? 'sí' : 'no'}</p>
        </section>
      )}
      <h2>Cambiar la política</h2>
      <form onSubmit={guardarPolitica}>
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
        <button type="submit" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </form>
    </main>
  );
}
