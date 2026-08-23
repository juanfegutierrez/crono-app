import type { SupabaseClient } from '@supabase/supabase-js';
import {
  liquidarJornada,
  liquidarPeriodo,
  obtenerTasaVigente,
  TASAS_COLOMBIA,
  type Festivo,
  type MarcasJornada,
  type PoliticaLaboral,
  type ResultadoLiquidacionPeriodo,
} from '@crono/domain';

const OFFSET_COLOMBIA_MINUTOS = -300;

export interface ResultadoCierrePeriodo {
  employeeId: string;
  resultado: ResultadoLiquidacionPeriodo;
  diasIncompletos: string[];
}

interface FilaTimeEntry {
  fecha: string;
  ingreso: string | null;
  salida_almuerzo: string | null;
  regreso_almuerzo: string | null;
  salida: string | null;
}

function primerYUltimoDia(mes: number, anio: number): { desde: string; hasta: string } {
  const desde = `${anio}-${String(mes).padStart(2, '0')}-01`;
  const diasEnMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const hasta = `${anio}-${String(mes).padStart(2, '0')}-${String(diasEnMes).padStart(2, '0')}`;
  return { desde, hasta };
}

/**
 * Cierra un periodo: liquida a cada empleado activo de la organización con
 * el motor real de packages/domain, excluyendo los días que no se puedan
 * liquidar (falta ingreso/salida, orden cronológico incorrecto, jornada
 * fuera de rango, etc.) en vez de fallar todo el cierre por un solo día
 * malo de un solo empleado — el motor mismo decide qué es válido, esta
 * función no reinventa esa lógica. Idempotente: se puede volver a llamar
 * (por ejemplo tras corregir un día) y recalcula/sobrescribe.
 */
export async function cerrarPeriodo(
  supabase: SupabaseClient,
  orgId: string,
  mes: number,
  anio: number,
  actorId: string
): Promise<ResultadoCierrePeriodo[]> {
  const { desde, hasta } = primerYUltimoDia(mes, anio);

  const { data: politicaFila, error: politicaError } = await supabase
    .from('work_policies')
    .select('dias_semana, descuento_almuerzo, valor_hora_ordinaria, vigente_desde, vigente_hasta')
    .eq('org_id', orgId)
    .lte('vigente_desde', hasta)
    .order('vigente_desde', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (politicaError) {
    throw new Error('No se pudo consultar la política laboral de la organización', { cause: politicaError });
  }
  if (!politicaFila) {
    throw new Error('La organización no tiene una política laboral configurada');
  }
  const politica: PoliticaLaboral = {
    orgId,
    vigenteDesde: politicaFila.vigente_desde,
    vigenteHasta: politicaFila.vigente_hasta,
    diasSemana: politicaFila.dias_semana,
    descuentoAlmuerzo: politicaFila.descuento_almuerzo,
    valorHoraOrdinaria: politicaFila.valor_hora_ordinaria,
  };

  const { data: festivosFilas, error: festivosError } = await supabase
    .from('holidays')
    .select('pais, fecha, nombre')
    .eq('pais', 'CO')
    .gte('fecha', desde)
    .lte('fecha', hasta);
  if (festivosError) {
    throw new Error('No se pudieron consultar los festivos del periodo', { cause: festivosError });
  }
  const festivos: Festivo[] = (festivosFilas ?? []).map((f) => ({
    pais: f.pais,
    fecha: f.fecha,
    nombre: f.nombre,
  }));

  const { data: empleados, error: empleadosError } = await supabase
    .from('employees')
    .select('id')
    .eq('org_id', orgId)
    .eq('activo', true);
  if (empleadosError) {
    throw new Error('No se pudieron consultar los empleados de la organización', { cause: empleadosError });
  }

  const resultados: ResultadoCierrePeriodo[] = [];

  for (const empleado of empleados ?? []) {
    const { data: filas, error: filasError } = await supabase
      .from('time_entries')
      .select('fecha, ingreso, salida_almuerzo, regreso_almuerzo, salida')
      .eq('employee_id', empleado.id)
      .gte('fecha', desde)
      .lte('fecha', hasta);
    if (filasError) {
      throw new Error(`No se pudieron consultar los fichajes del empleado ${empleado.id}`, { cause: filasError });
    }

    const jornadas: MarcasJornada[] = [];
    const diasIncompletos: string[] = [];

    for (const fila of (filas ?? []) as FilaTimeEntry[]) {
      if (!fila.ingreso || !fila.salida) {
        diasIncompletos.push(fila.fecha);
        continue;
      }
      const marcas: MarcasJornada = {
        fecha: fila.fecha,
        ingreso: fila.ingreso,
        salidaAlmuerzo: fila.salida_almuerzo,
        regresoAlmuerzo: fila.regreso_almuerzo,
        salida: fila.salida,
      };
      try {
        const tasaDelDia = obtenerTasaVigente(fila.fecha, TASAS_COLOMBIA);
        liquidarJornada(marcas, tasaDelDia, festivos, OFFSET_COLOMBIA_MINUTOS, politica.descuentoAlmuerzo);
        jornadas.push(marcas);
      } catch {
        diasIncompletos.push(fila.fecha);
      }
    }

    const resultado = liquidarPeriodo({
      employeeId: empleado.id,
      mes,
      anio,
      jornadas,
      politica,
      festivos,
      utcOffsetMinutos: OFFSET_COLOMBIA_MINUTOS,
    });

    resultados.push({ employeeId: empleado.id, resultado, diasIncompletos });
  }

  // Step 1: Upsert the period WITHOUT marking it as closed yet
  const { data: periodoFila, error: periodoError } = await supabase
    .from('periods')
    .upsert(
      {
        org_id: orgId,
        mes,
        anio,
        // Keep current estado if updating, default to 'abierto' if new
      },
      { onConflict: 'org_id,mes,anio' }
    )
    .select('id')
    .single();
  if (periodoError || !periodoFila) {
    throw new Error('No se pudo registrar el cierre del periodo', { cause: periodoError });
  }

  // Step 2: Write all period_summaries
  for (const { employeeId, resultado } of resultados) {
    const { error: resumenError } = await supabase.from('period_summaries').upsert(
      {
        org_id: orgId,
        employee_id: employeeId,
        period_id: periodoFila.id,
        cuota_horas: resultado.cuotaHoras,
        minutos: resultado.minutos,
        valor_pesos: resultado.valorPesos,
      },
      { onConflict: 'employee_id,period_id' }
    );
    if (resumenError) {
      throw new Error(`No se pudo guardar el resumen del empleado ${employeeId}`, { cause: resumenError });
    }
  }

  // Step 3: Only after ALL summaries succeed, mark the period as closed
  const { error: cierreError } = await supabase
    .from('periods')
    .update({
      estado: 'cerrado',
      cerrado_por: actorId,
      cerrado_en: new Date().toISOString(),
    })
    .eq('id', periodoFila.id);
  if (cierreError) {
    throw new Error('No se pudo marcar el cierre del periodo', { cause: cierreError });
  }

  return resultados;
}
