export interface Festivo {
  pais: string;
  fecha: string; // 'YYYY-MM-DD'
  nombre: string;
}

// Verificar cada año contra el calendario oficial (circular del Ministerio
// del Interior) antes de sembrar en producción — esta lista es para
// desarrollo y pruebas. 19 festivos en 2026 tras la adición del 13 de
// julio (Virgen de Chiquinquirá) por primera vez ese año.
export const FESTIVOS_COLOMBIA_2026: Festivo[] = [
  { pais: 'CO', fecha: '2026-01-01', nombre: 'Año Nuevo' },
  { pais: 'CO', fecha: '2026-01-12', nombre: 'Reyes Magos' },
  { pais: 'CO', fecha: '2026-03-23', nombre: 'San José' },
  { pais: 'CO', fecha: '2026-04-02', nombre: 'Jueves Santo' },
  { pais: 'CO', fecha: '2026-04-03', nombre: 'Viernes Santo' },
  { pais: 'CO', fecha: '2026-05-01', nombre: 'Día del Trabajo' },
  { pais: 'CO', fecha: '2026-05-18', nombre: 'Ascensión del Señor' },
  { pais: 'CO', fecha: '2026-06-08', nombre: 'Corpus Christi' },
  { pais: 'CO', fecha: '2026-06-15', nombre: 'Sagrado Corazón' },
  { pais: 'CO', fecha: '2026-06-29', nombre: 'San Pedro y San Pablo' },
  { pais: 'CO', fecha: '2026-07-13', nombre: 'Virgen de Chiquinquirá' },
  { pais: 'CO', fecha: '2026-07-20', nombre: 'Independencia de Colombia' },
  { pais: 'CO', fecha: '2026-08-07', nombre: 'Batalla de Boyacá' },
  { pais: 'CO', fecha: '2026-08-17', nombre: 'Asunción de la Virgen' },
  { pais: 'CO', fecha: '2026-10-12', nombre: 'Día de la Raza' },
  { pais: 'CO', fecha: '2026-11-02', nombre: 'Todos los Santos' },
  { pais: 'CO', fecha: '2026-11-16', nombre: 'Independencia de Cartagena' },
  { pais: 'CO', fecha: '2026-12-08', nombre: 'Inmaculada Concepción' },
  { pais: 'CO', fecha: '2026-12-25', nombre: 'Navidad' },
];

export function esFestivo(fecha: string, festivos: Festivo[]): boolean {
  return festivos.some((f) => f.fecha === fecha);
}
