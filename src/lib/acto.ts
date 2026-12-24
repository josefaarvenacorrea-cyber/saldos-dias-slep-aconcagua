import 'server-only';
import { headers } from 'next/headers';
import type { ActoFirma } from './postergaciones.ts';

/** La dirección desde la que llegó la solicitud que se está atendiendo. */
export async function ipActual(): Promise<string | null> {
  const h = await headers();
  return (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || null;
}

/**
 * Deja constancia de quién firmó, cuándo y desde qué dirección. Es lo que convierte la imagen de
 * la firma en algo verificable: la imagen es la formalidad, este registro es la prueba.
 */
export async function actoDe(nombre: string, rut: string): Promise<ActoFirma> {
  return { nombre, rut, en: new Date().toISOString(), ip: await ipActual() };
}
