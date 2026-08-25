export const OFFSET_COLOMBIA_MINUTOS = -300;

/**
 * Desplaza un instante UTC por el offset de Colombia (-5h, sin horario de
 * verano). Leer los campos UTC del resultado da la hora/fecha de pared en
 * Colombia — el mismo truco en todos los sitios de este proyecto que
 * necesitan "qué hora/día es en Colombia ahora mismo", porque
 * Postgres/PostgREST siempre normaliza timestamptz a UTC al leerlo de
 * vuelta (ver hallazgo de la revisión final de fichaje-cierre-periodo).
 */
export function aInstanteColombia(instante: Date | string | number): Date {
  const ms = instante instanceof Date ? instante.getTime() : new Date(instante).getTime();
  return new Date(ms + OFFSET_COLOMBIA_MINUTOS * 60000);
}

/** "YYYY-MM-DD" en fecha de Colombia. */
export function fechaHoyColombia(ahora: Date = new Date()): string {
  return aInstanteColombia(ahora).toISOString().slice(0, 10);
}

/** "HH:mm" en hora de Colombia, o '—' si no hay valor — para mostrarle al usuario una hora ya marcada. */
export function horaColombia(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  return aInstanteColombia(isoString).toISOString().slice(11, 16);
}

/** "YYYY-MM-DDTHH:mm" en hora de Colombia — para prellenar un <input type="datetime-local">. */
export function isoADatetimeLocal(isoString: string | null): string {
  if (!isoString) return '';
  return aInstanteColombia(isoString).toISOString().slice(0, 16);
}

/**
 * "YYYY-MM-DD" en fecha de Colombia de un timestamp, o null si el string no
 * es una fecha válida (para que el llamador pueda convertir eso en un 400 en
 * vez de dejar que se lance un RangeError sin manejar).
 */
export function fechaColombiaDe(isoString: string): string | null {
  const ms = new Date(isoString).getTime();
  if (!Number.isFinite(ms)) return null;
  return aInstanteColombia(ms).toISOString().slice(0, 10);
}

/** Primer y último día de un mes calendario, como "YYYY-MM-DD". */
export function primerYUltimoDia(mes: number, anio: number): { desde: string; hasta: string } {
  const desde = `${anio}-${String(mes).padStart(2, '0')}-01`;
  const diasEnMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const hasta = `${anio}-${String(mes).padStart(2, '0')}-${String(diasEnMes).padStart(2, '0')}`;
  return { desde, hasta };
}
