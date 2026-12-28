import 'server-only';
import { headers } from 'next/headers';
import { estamparFirma } from './firmas.ts';
import type { ActoFirma } from './postergaciones.ts';

/** La dirección desde la que llegó la solicitud que se está atendiendo. */
export async function ipActual(): Promise<string | null> {
  const h = await headers();
  return (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || null;
}

/**
 * Deja constancia de quién firmó, cuándo y desde qué dirección. Es lo que convierte la imagen de
 * la firma en algo verificable: la imagen es la formalidad, este registro es la prueba.
 *
 * `imagen` es la firma guardada que se está estampando. Se guarda una copia y el acto lleva su
 * hash, para que el documento siga mostrando esa imagen aunque la persona la cambie después.
 */
export async function actoDe(nombre: string, rut: string, imagen: string): Promise<ActoFirma> {
  const en = new Date().toISOString();
  const [ip, hashImagen] = await Promise.all([ipActual(), estamparFirma(imagen)]);
  return { nombre, rut, en, ip, hashImagen };
}
