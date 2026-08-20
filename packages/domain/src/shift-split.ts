export interface Tramo {
  inicio: Date;
  fin: Date;
  banda: 'diurno' | 'nocturno';
}

export function duracionMinutos(tramo: Tramo): number {
  return (tramo.fin.getTime() - tramo.inicio.getTime()) / 60000;
}

function parsearHora(hhmm: string): { horas: number; minutos: number } {
  const [horas, minutos] = hhmm.split(':').map(Number);
  return { horas, minutos };
}

function instanteLocal(
  anio: number,
  mes: number,
  dia: number,
  hora: number,
  minuto: number,
  utcOffsetMinutos: number
): Date {
  return new Date(Date.UTC(anio, mes - 1, dia, hora, minuto, 0, 0) - utcOffsetMinutos * 60000);
}

function ventanaNocturna(
  anio: number,
  mes: number,
  dia: number,
  horaInicio: string,
  horaFin: string,
  utcOffsetMinutos: number
): [Date, Date] {
  const { horas: hIni, minutos: mIni } = parsearHora(horaInicio);
  const { horas: hFin, minutos: mFin } = parsearHora(horaFin);
  const inicio = instanteLocal(anio, mes, dia, hIni, mIni, utcOffsetMinutos);
  const fin = new Date(
    Date.UTC(anio, mes - 1, dia + 1, hFin, mFin, 0, 0) - utcOffsetMinutos * 60000
  );
  return [inicio, fin];
}

/**
 * Parte el intervalo [inicio, fin) en tramos diurno/nocturno, en orden
 * cronológico. La ventana nocturna se repite cada día natural de la
 * organización (definido por fechaBase + utcOffsetMinutos), por eso se
 * generan las ventanas de los tres días que puedan tocar el intervalo.
 */
export function partirEnBandas(
  inicio: Date,
  fin: Date,
  horaNocturnaInicio: string,
  horaNocturnaFin: string,
  fechaBase: string,
  utcOffsetMinutos: number
): Tramo[] {
  const [anio, mes, dia] = fechaBase.split('-').map(Number);

  const ventanas: [Date, Date][] = [-1, 0, 1].map((offsetDias) => {
    const fechaVentana = new Date(Date.UTC(anio, mes - 1, dia + offsetDias));
    return ventanaNocturna(
      fechaVentana.getUTCFullYear(),
      fechaVentana.getUTCMonth() + 1,
      fechaVentana.getUTCDate(),
      horaNocturnaInicio,
      horaNocturnaFin,
      utcOffsetMinutos
    );
  });

  const cortes = new Set<number>([inicio.getTime(), fin.getTime()]);
  for (const [vIni, vFin] of ventanas) {
    if (vIni.getTime() > inicio.getTime() && vIni.getTime() < fin.getTime()) cortes.add(vIni.getTime());
    if (vFin.getTime() > inicio.getTime() && vFin.getTime() < fin.getTime()) cortes.add(vFin.getTime());
  }
  const puntos = [...cortes].sort((a, b) => a - b);

  const tramos: Tramo[] = [];
  for (let i = 0; i < puntos.length - 1; i++) {
    const segInicio = new Date(puntos[i]);
    const segFin = new Date(puntos[i + 1]);
    const medio = (segInicio.getTime() + segFin.getTime()) / 2;
    const esNocturno = ventanas.some(([vIni, vFin]) => medio >= vIni.getTime() && medio < vFin.getTime());
    tramos.push({ inicio: segInicio, fin: segFin, banda: esNocturno ? 'nocturno' : 'diurno' });
  }

  return fusionarTramos(tramos);
}

function fusionarTramos(tramos: Tramo[]): Tramo[] {
  const resultado: Tramo[] = [];
  for (const tramo of tramos) {
    const anterior = resultado[resultado.length - 1];
    if (anterior && anterior.banda === tramo.banda && anterior.fin.getTime() === tramo.inicio.getTime()) {
      anterior.fin = tramo.fin;
    } else {
      resultado.push({ ...tramo });
    }
  }
  return resultado;
}
