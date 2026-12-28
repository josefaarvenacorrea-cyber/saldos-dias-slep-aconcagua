import { createHash } from 'node:crypto';
import type { Permiso } from './permisos.ts';
import type { ActoFirma, Postergacion } from './postergaciones.ts';
import type { VersionPdf } from './pdf/versiones.ts';

/**
 * Qué imagen de firma lleva cada espacio de un formulario, en el PDF y en la vista.
 *
 * Al firmar se guarda una copia de la imagen que se estampó, y el acto de firma queda con su hash.
 * Así el documento sale siempre con esa imagen, aunque la persona cambie o borre después su firma
 * en Mi firma. Cada imagen se guarda una sola vez, aunque firme muchos documentos.
 *
 * Lo firmado antes de que se guardaran estas copias no tiene hash. Para eso se usa la firma que la
 * persona tenga guardada hoy, que es como funcionaba antes.
 *
 * Vive aparte de la base de datos para poder probarlo sin servidor: quien lo usa le dice de dónde
 * sacar cada imagen.
 */

/** El hash con que se guarda la copia de una imagen. La misma imagen da siempre el mismo. */
export function hashDeImagen(imagen: string): string {
  return createHash('sha256').update(imagen).digest('hex');
}

/** De dónde sacar las imágenes: la copia guardada al firmar, o la firma que la persona tiene hoy. */
export interface FuentesDeFirma {
  estampada(hash: string): Promise<string | null>;
  actual(rut: string | null): Promise<string | null>;
}

/**
 * La imagen de un espacio de firma: ninguna si nadie lo firmó, la que se estampó al firmar si hay
 * copia, y si no la hay, la firma que tiene hoy la persona de ese RUT. La firma de hoy no se
 * consulta cuando hay copia, así que cambiarla no puede colarse en lo ya firmado.
 */
export async function imagenDelActo(
  acto: ActoFirma | null,
  rut: string | null,
  fuentes: FuentesDeFirma,
): Promise<string | null> {
  if (!acto) return null;
  if (acto.hashImagen) {
    const estampada = await fuentes.estampada(acto.hashImagen);
    if (estampada) return estampada;
  }
  return fuentes.actual(rut);
}

export interface ImagenesPermiso {
  solicitud: string | null;
  jefatura: string | null;
}

/**
 * Las firmas del formulario de un permiso. La versión para firmar en DocDigital lleva solo la de
 * quien lo pidió.
 */
export async function imagenesDePermiso(
  p: Pick<Permiso, 'rut' | 'jefaturaRut' | 'firmaSolicitud' | 'firmaJefatura'>,
  fuentes: FuentesDeFirma,
  version: VersionPdf = 'ambas',
): Promise<ImagenesPermiso> {
  const [solicitud, jefatura] = await Promise.all([
    imagenDelActo(p.firmaSolicitud, p.rut, fuentes),
    version === 'ambas' ? imagenDelActo(p.firmaJefatura, p.jefaturaRut, fuentes) : null,
  ]);
  return { solicitud, jefatura };
}

export interface ImagenesPostergacion {
  solicitud: string | null;
  jefatura: string | null;
  aceptacion: string | null;
}

/**
 * Las firmas del formulario de postergación. El funcionario firma dos veces, en la sección I y en
 * la III, y cada sección lleva la imagen con que firmó en ese momento.
 */
export async function imagenesDePostergacion(
  p: Pick<Postergacion, 'rut' | 'jefaturaRut' | 'firmaSolicitud' | 'firmaJefatura' | 'firmaAceptacion'>,
  fuentes: FuentesDeFirma,
): Promise<ImagenesPostergacion> {
  const [solicitud, jefatura, aceptacion] = await Promise.all([
    imagenDelActo(p.firmaSolicitud, p.rut, fuentes),
    imagenDelActo(p.firmaJefatura, p.jefaturaRut, fuentes),
    imagenDelActo(p.firmaAceptacion, p.rut, fuentes),
  ]);
  return { solicitud, jefatura, aceptacion };
}
