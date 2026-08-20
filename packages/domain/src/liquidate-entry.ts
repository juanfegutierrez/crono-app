import type { MarcasJornada, TasaLaboral } from './types';
import type { Festivo } from './holidays';
import { partirEnBandas, type Tramo } from './shift-split';
import { clasificarDia, type ClasificacionDia } from './day-classification';

export interface JornadaClasificada {
  fecha: string;
  clasificacion: ClasificacionDia;
  tramos: Tramo[]; // en orden cronológico, sin el almuerzo
}

const MAX_JORNADA_MINUTOS = 18 * 60;

export function liquidarJornada(
  marcas: MarcasJornada,
  tasa: TasaLaboral,
  festivos: Festivo[],
  utcOffsetMinutos: number
): JornadaClasificada {
  const intervalos = intervalosTrabajados(marcas);
  const duracionTotal = intervalos.reduce(
    (acc, [ini, fin]) => acc + (fin.getTime() - ini.getTime()) / 60000,
    0
  );
  if (duracionTotal <= 0 || duracionTotal > MAX_JORNADA_MINUTOS) {
    throw new Error(
      `Jornada inválida el ${marcas.fecha}: ${duracionTotal} minutos (debe ser > 0 y <= ${MAX_JORNADA_MINUTOS})`
    );
  }
  const tramos = intervalos.flatMap(([ini, fin]) =>
    partirEnBandas(ini, fin, tasa.horaNocturnaInicio, tasa.horaNocturnaFin, marcas.fecha, utcOffsetMinutos)
  );
  const clasificacion = clasificarDia(marcas.fecha, festivos);
  return { fecha: marcas.fecha, clasificacion, tramos };
}

function intervalosTrabajados(marcas: MarcasJornada): [Date, Date][] {
  const ingreso = new Date(marcas.ingreso);
  const salida = new Date(marcas.salida);
  if (marcas.salidaAlmuerzo && marcas.regresoAlmuerzo) {
    const salidaAlmuerzo = new Date(marcas.salidaAlmuerzo);
    const regresoAlmuerzo = new Date(marcas.regresoAlmuerzo);
    return [
      [ingreso, salidaAlmuerzo],
      [regresoAlmuerzo, salida],
    ];
  }
  // Marcaje de almuerzo incompleto: no se descuenta (regla del motor original).
  return [[ingreso, salida]];
}
