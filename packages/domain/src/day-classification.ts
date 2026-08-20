import type { Festivo } from './holidays';
import { esFestivo } from './holidays';

export interface ClasificacionDia {
  esDominical: boolean;
  esFestivo: boolean;
}

export function clasificarDia(fecha: string, festivos: Festivo[]): ClasificacionDia {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const diaSemana = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay(); // 0 = domingo
  return {
    esDominical: diaSemana === 0,
    esFestivo: esFestivo(fecha, festivos),
  };
}

export function esDiaDominicalOFestivo(c: ClasificacionDia): boolean {
  return c.esDominical || c.esFestivo;
}
