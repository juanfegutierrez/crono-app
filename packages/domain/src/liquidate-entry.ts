import type { MarcasJornada, TasaLaboral } from './types';
import type { Festivo } from './holidays';
import { partirEnBandas, type Tramo } from './shift-split';
import { clasificarDia, type ClasificacionDia } from './day-classification';

export interface JornadaClasificada {
  fecha: string;
  clasificacion: ClasificacionDia;
  tramos: Tramo[]; // en orden cronológico; sin el almuerzo salvo que la política no lo descuente
}

const MAX_JORNADA_MINUTOS = 18 * 60;

export function liquidarJornada(
  marcas: MarcasJornada,
  tasa: TasaLaboral,
  festivos: Festivo[],
  utcOffsetMinutos: number,
  descuentoAlmuerzo: boolean = true
): JornadaClasificada {
  const intervalos = intervalosTrabajados(marcas, descuentoAlmuerzo);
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

/**
 * Convierte una marca ISO en `Date`, exigiendo que sea parseable. Sin este
 * chequeo un string basura produce `NaN`, y como toda comparación con `NaN`
 * es `false`, la jornada pasaría silenciosamente la validación de duración
 * aportando cero minutos.
 */
function parsearMarca(iso: string, fecha: string): Date {
  const instante = new Date(iso);
  if (!Number.isFinite(instante.getTime())) {
    throw new Error(`Marca de tiempo inválida en la jornada del ${fecha}: "${iso}"`);
  }
  return instante;
}

function intervalosTrabajados(
  marcas: MarcasJornada,
  descuentoAlmuerzo: boolean = true
): [Date, Date][] {
  const ingreso = parsearMarca(marcas.ingreso, marcas.fecha);
  const salida = parsearMarca(marcas.salida, marcas.fecha);
  const salidaAlmuerzo = marcas.salidaAlmuerzo
    ? parsearMarca(marcas.salidaAlmuerzo, marcas.fecha)
    : null;
  const regresoAlmuerzo = marcas.regresoAlmuerzo
    ? parsearMarca(marcas.regresoAlmuerzo, marcas.fecha)
    : null;
  const almuerzoCompleto = salidaAlmuerzo !== null && regresoAlmuerzo !== null;

  // Las marcas presentes deben ser monótonas no decrecientes en su orden
  // lógico. Sin esto, un almuerzo invertido puede sumar una duración total
  // válida mientras algún intervalo individual es negativo, y el partidor de
  // bandas terminaría pagando una duración distinta a la validada. El chequeo
  // depende de qué marcas hay, no de la política: unas marcas incoherentes
  // son datos malos aunque no se descuente el almuerzo.
  const secuencia: Date[] =
    almuerzoCompleto && salidaAlmuerzo && regresoAlmuerzo
      ? [ingreso, salidaAlmuerzo, regresoAlmuerzo, salida]
      : [ingreso, salida];
  for (let i = 0; i < secuencia.length - 1; i++) {
    if (secuencia[i].getTime() > secuencia[i + 1].getTime()) {
      throw new Error(`Marcas fuera de orden en la jornada del ${marcas.fecha}`);
    }
  }

  // Si la política no descuenta el almuerzo, la jornada va entera de ingreso
  // a salida aunque el almuerzo esté marcado.
  if (descuentoAlmuerzo && almuerzoCompleto && salidaAlmuerzo && regresoAlmuerzo) {
    return [
      [ingreso, salidaAlmuerzo],
      [regresoAlmuerzo, salida],
    ];
  }
  // Marcaje de almuerzo incompleto: no se descuenta (regla del motor original).
  return [[ingreso, salida]];
}
