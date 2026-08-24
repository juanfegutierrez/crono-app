'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

interface Empleado {
  id: string;
  nombre: string;
  email: string | null;
  activo: boolean;
}

interface Resumen {
  employee_id: string;
  cuota_horas: number;
  minutos: Record<string, number>;
  valor_pesos: Record<string, number>;
  employees: { nombre: string } | null;
}

interface ResultadoCierre {
  employeeId: string;
  resultado: {
    cuotaHoras: number;
    minutos: Record<string, number>;
    valorPesos: Record<string, number>;
  };
  diasIncompletos: string[];
}

interface Fichaje {
  id: string;
  org_id: string;
  employee_id: string;
  fecha: string;
  ingreso: string | null;
  salida_almuerzo: string | null;
  regreso_almuerzo: string | null;
  salida: string | null;
  origen: string;
  estado: string;
}

function conOffsetColombia(valor: string): string | null {
  return valor ? `${valor}:00-05:00` : null;
}

const OFFSET_COLOMBIA_MINUTOS = -300;

function isoADatetimeLocal(isoString: string | null): string {
  if (!isoString) return '';
  // Postgres/PostgREST devuelve el timestamptz en UTC (+00:00), no en hora de
  // Colombia — hay que restar las 5 horas antes de extraer YYYY-MM-DDTHH:mm,
  // igual que fechaHoyColombia() en marcar/route.ts.
  const local = new Date(new Date(isoString).getTime() + OFFSET_COLOMBIA_MINUTOS * 60000);
  return local.toISOString().slice(0, 16);
}

export default function PeriodosPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;

  const hoy = new Date();
  const [mes, setMes] = useState(hoy.getUTCMonth() + 1);
  const [anio, setAnio] = useState(hoy.getUTCFullYear());
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [resumenes, setResumenes] = useState<Resumen[]>([]);
  const [fichajes, setFichajes] = useState<Fichaje[]>([]);
  const [resultadosCierre, setResultadosCierre] = useState<ResultadoCierre[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [cerrando, setCerrando] = useState(false);

  const [empleadoIdEdicion, setEmpleadoIdEdicion] = useState('');
  const [fechaEdicion, setFechaEdicion] = useState('');
  const [ingresoEdicion, setIngresoEdicion] = useState('');
  const [salidaAlmuerzoEdicion, setSalidaAlmuerzoEdicion] = useState('');
  const [regresoAlmuerzoEdicion, setRegresoAlmuerzoEdicion] = useState('');
  const [salidaEdicion, setSalidaEdicion] = useState('');
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);

  async function cargarDatos() {
    setError(null);
    setCargando(true);
    try {
      const [respuestaEmpleados, respuestaPeriodo, respuestaFichajes] = await Promise.all([
        fetch(`/api/employees?orgId=${orgId}`),
        fetch(`/api/periods?orgId=${orgId}&mes=${mes}&anio=${anio}`),
        fetch(`/api/time-entries?orgId=${orgId}&mes=${mes}&anio=${anio}`),
      ]);
      const datosEmpleados = await respuestaEmpleados.json().catch(() => null);
      const datosPeriodo = await respuestaPeriodo.json().catch(() => null);
      const datosFichajes = await respuestaFichajes.json().catch(() => null);
      if (!respuestaEmpleados.ok || !respuestaPeriodo.ok || !respuestaFichajes.ok) {
        setError(datosEmpleados?.error ?? datosPeriodo?.error ?? datosFichajes?.error ?? 'No se pudo cargar el periodo');
        return;
      }
      setEmpleados(datosEmpleados?.employees ?? []);
      setResumenes(datosPeriodo?.resumenes ?? []);
      setFichajes(datosFichajes?.entries ?? []);
    } finally {
      setCargando(false);
    }
  }

  async function cerrarPeriodoActual() {
    setError(null);
    setCerrando(true);
    try {
      const respuesta = await fetch('/api/periods/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orgId, mes, anio }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo cerrar el periodo');
        return;
      }
      setResultadosCierre(datos?.resultados ?? []);
      await cargarDatos();
    } finally {
      setCerrando(false);
    }
  }

  async function guardarEdicion(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);
    setGuardandoEdicion(true);
    try {
      const respuesta = await fetch('/api/time-entries', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgId,
          employeeId: empleadoIdEdicion,
          fecha: fechaEdicion,
          ingreso: conOffsetColombia(ingresoEdicion),
          salidaAlmuerzo: conOffsetColombia(salidaAlmuerzoEdicion),
          regresoAlmuerzo: conOffsetColombia(regresoAlmuerzoEdicion),
          salida: conOffsetColombia(salidaEdicion),
        }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(datos?.error ?? 'No se pudo corregir el fichaje');
        return;
      }
      setFechaEdicion('');
      setIngresoEdicion('');
      setSalidaAlmuerzoEdicion('');
      setRegresoAlmuerzoEdicion('');
      setSalidaEdicion('');
      await cargarDatos();
    } finally {
      setGuardandoEdicion(false);
    }
  }

  useEffect(() => {
    if (empleadoIdEdicion && fechaEdicion) {
      const fichaje = fichajes.find(
        (f) => f.employee_id === empleadoIdEdicion && f.fecha === fechaEdicion
      );
      if (fichaje) {
        setIngresoEdicion(isoADatetimeLocal(fichaje.ingreso));
        setSalidaAlmuerzoEdicion(isoADatetimeLocal(fichaje.salida_almuerzo));
        setRegresoAlmuerzoEdicion(isoADatetimeLocal(fichaje.regreso_almuerzo));
        setSalidaEdicion(isoADatetimeLocal(fichaje.salida));
      } else {
        setIngresoEdicion('');
        setSalidaAlmuerzoEdicion('');
        setRegresoAlmuerzoEdicion('');
        setSalidaEdicion('');
      }
    }
  }, [empleadoIdEdicion, fechaEdicion, fichajes]);

  return (
    <main>
      <h1>Periodos</h1>
      {error && <p role="alert">{error}</p>}
      <label>
        Mes
        <input
          type="number"
          min="1"
          max="12"
          value={mes}
          onChange={(e) => setMes(Number(e.target.value))}
        />
      </label>
      <label>
        Año
        <input type="number" value={anio} onChange={(e) => setAnio(Number(e.target.value))} />
      </label>
      <button
        onClick={() => {
          setResultadosCierre(null);
          cargarDatos();
        }}
        disabled={cargando}
      >
        {cargando ? 'Cargando…' : 'Cargar periodo'}
      </button>

      <table>
        <thead>
          <tr>
            <th>Empleado</th>
            <th>Cuota (h)</th>
            <th>Total</th>
            <th>Días incompletos</th>
          </tr>
        </thead>
        <tbody>
          {empleados.map((empleado) => {
            const resumen = resumenes.find((r) => r.employee_id === empleado.id);
            const cierre = resultadosCierre?.find((r) => r.employeeId === empleado.id);
            return (
              <tr key={empleado.id}>
                <td>{empleado.nombre}</td>
                <td>{resumen?.cuota_horas ?? '—'}</td>
                <td>{resumen ? resumen.valor_pesos.total : '—'}</td>
                <td>
                  {cierre && cierre.diasIncompletos.length > 0
                    ? `${cierre.diasIncompletos.length}: ${cierre.diasIncompletos.join(', ')}`
                    : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <button onClick={cerrarPeriodoActual} disabled={cerrando || empleados.length === 0}>
        {cerrando ? 'Cerrando…' : 'Cerrar periodo'}
      </button>

      <h2>Corregir un fichaje</h2>
      <form onSubmit={guardarEdicion}>
        <label>
          Empleado
          <select
            value={empleadoIdEdicion}
            onChange={(e) => setEmpleadoIdEdicion(e.target.value)}
            required
          >
            <option value="">Elegir…</option>
            {empleados.map((empleado) => (
              <option key={empleado.id} value={empleado.id}>
                {empleado.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Fecha
          <input
            type="date"
            value={fechaEdicion}
            onChange={(e) => setFechaEdicion(e.target.value)}
            required
          />
        </label>
        <label>
          Ingreso
          <input
            type="datetime-local"
            value={ingresoEdicion}
            onChange={(e) => setIngresoEdicion(e.target.value)}
          />
        </label>
        <label>
          Salida a almuerzo
          <input
            type="datetime-local"
            value={salidaAlmuerzoEdicion}
            onChange={(e) => setSalidaAlmuerzoEdicion(e.target.value)}
          />
        </label>
        <label>
          Regreso de almuerzo
          <input
            type="datetime-local"
            value={regresoAlmuerzoEdicion}
            onChange={(e) => setRegresoAlmuerzoEdicion(e.target.value)}
          />
        </label>
        <label>
          Salida
          <input
            type="datetime-local"
            value={salidaEdicion}
            onChange={(e) => setSalidaEdicion(e.target.value)}
          />
        </label>
        <button type="submit" disabled={guardandoEdicion}>
          {guardandoEdicion ? 'Guardando…' : 'Guardar corrección'}
        </button>
      </form>
    </main>
  );
}
