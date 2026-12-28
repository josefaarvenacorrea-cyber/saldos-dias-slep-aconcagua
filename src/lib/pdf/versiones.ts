import type { EstadoPermiso } from '../permisos.ts';

/**
 * El PDF de un permiso se descarga en dos versiones.
 *
 * - "funcionario": solo con la firma de quien lo pidió, y el espacio de la jefatura en blanco para
 *   que lo firme fuera de la plataforma, en DocDigital. Viene marcado "Sí": firmarlo allá es
 *   aprobarlo (ver casillasJefatura). Se ofrece mientras el permiso espera a la jefatura. Después
 *   ya no: si respondió aquí, el formulario quedó firmado y Power Automate lo registró, y firmarlo
 *   otra vez afuera lo haría quedar registrado dos veces.
 * - "ambas": con la firma de quien lo pidió y la de la jefatura, apenas la jefatura responde en la
 *   plataforma. Es el mismo documento que se archiva y se manda por correo.
 *
 * El permiso cerrado como firmado por DocDigital no tiene ninguna de las dos: el documento firmado
 * es el de DocDigital, y la plataforma no tiene la firma de la jefatura para ponerla.
 */
export type VersionPdf = 'funcionario' | 'ambas';

export function versionesPdf(estado: EstadoPermiso): VersionPdf[] {
  if (estado === 'pendiente_jefatura') return ['funcionario'];
  if (estado === 'autorizado' || estado === 'rechazado') return ['ambas'];
  return [];
}

/**
 * Qué casilla de "Jefatura aprueba permiso" va marcada. El PDF para DocDigital ya viene con "Sí",
 * como lo definió Gestión de Personas: firmarlo allá es aprobarlo. Si la jefatura no lo aprueba,
 * no lo firma allá y lo responde en la plataforma con "No apruebo". Sin versión es el formulario
 * en pantalla, donde el permiso cerrado por DocDigital cuenta como aprobado.
 */
export function casillasJefatura(estado: EstadoPermiso, version?: VersionPdf): { si: boolean; no: boolean } {
  if (version === 'funcionario') return { si: true, no: false };
  return { si: estado === 'autorizado' || estado === 'firmado_docdigital', no: estado === 'rechazado' };
}

/** Por qué no se puede descargar esa versión, dicho para quien apretó el botón. Null si se puede. */
export function motivoSinVersion(estado: EstadoPermiso, version: VersionPdf): string | null {
  if (versionesPdf(estado).includes(version)) return null;
  if (estado === 'firmado_docdigital') {
    return 'Este permiso se firmó por DocDigital: el documento firmado es el de DocDigital.';
  }
  return version === 'funcionario'
    ? 'La jefatura ya respondió este permiso en la plataforma. Descarga el PDF con las dos firmas.'
    : 'La jefatura todavía no firma este permiso en la plataforma.';
}

/** El parámetro `firmas` de la dirección: 1 es solo la firma del funcionario, 2 son las dos. */
export function versionDelParametro(valor: string): VersionPdf | null {
  if (valor === '1') return 'funcionario';
  if (valor === '2') return 'ambas';
  return null;
}

/** Dónde se descarga una versión del PDF de un permiso. */
export function enlacePdf(codigo: string, version: VersionPdf): string {
  return `/api/documentos/${encodeURIComponent(codigo)}?firmas=${version === 'funcionario' ? 1 : 2}&descargar=1`;
}

/**
 * Nombre con que se archiva el documento, pensado para que ordene bien en la carpeta. La versión
 * con una sola firma lleva un agregado, para que nadie la confunda con el formulario completo.
 */
export function nombreArchivo(nombre: string, codigo: string, version?: VersionPdf): string {
  const limpio = nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z\s]/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 3)
    .join('_');
  const agregado = version === 'funcionario' ? '_para_firma_jefatura' : '';
  return `${limpio || 'Funcionario'}_${codigo}${agregado}.pdf`;
}
