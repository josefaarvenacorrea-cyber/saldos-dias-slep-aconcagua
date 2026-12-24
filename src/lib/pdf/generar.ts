import 'server-only';
import { renderToBuffer } from '@react-pdf/renderer';
import { firmaDe, firmaPorRut } from '../firmas.ts';
import { consulta } from '../db.ts';
import type { Permiso } from '../permisos.ts';
import type { Postergacion } from '../postergaciones.ts';
import { PermisoPdf } from './PermisoPdf.tsx';
import { PostergacionPdf } from './PostergacionPdf.tsx';
import type { VersionPdf } from './versiones.ts';

/**
 * Arma el PDF de cada formulario a partir de los datos ya congelados en la solicitud, así que el
 * documento sale siempre igual: la ficha del funcionario es la copia que se guardó al pedir, y las
 * firmas llevan la fecha y hora en que se hicieron.
 */

/** La firma guardada de una persona, buscada por su RUT. */
async function firmaDeRut(rut: string | null): Promise<string | null> {
  return firmaPorRut(rut);
}

/**
 * El formulario de un permiso. Por defecto, con todas las firmas que tenga; con la versión
 * "funcionario", solo con la de quien lo pidió, para que la jefatura lo firme en DocDigital.
 */
export async function pdfDePermiso(p: Permiso, version: VersionPdf = 'ambas'): Promise<Buffer> {
  const conJefatura = version === 'ambas';
  const [solicitud, jefatura] = await Promise.all([
    firmaDeRut(p.rut),
    conJefatura ? firmaDeRut(p.jefaturaRut) : Promise.resolve(null),
  ]);
  return renderToBuffer(PermisoPdf({ p, firmas: { solicitud, jefatura }, version }));
}

export async function pdfDePostergacion(p: Postergacion): Promise<Buffer> {
  const [funcionario, jefatura] = await Promise.all([firmaDeRut(p.rut), firmaDeRut(p.jefaturaRut)]);
  return renderToBuffer(
    PostergacionPdf({
      p,
      firmas: { solicitud: funcionario, jefatura, aceptacion: p.firmaAceptacion ? funcionario : null },
    }),
  );
}

// Vive en versiones.ts para poder probarlo sin servidor; se sigue importando desde aquí.
export { nombreArchivo } from './versiones.ts';

/** Correo institucional de una persona, para que el flujo sepa a quién escribirle. */
export async function correoDe(rut: string | null): Promise<string | null> {
  if (!rut) return null;
  const [fila] = await consulta<{ email: string | null; email_alt: string | null }>(
    'select email, email_alt from usuarios where rut = $1',
    [rut],
  );
  return fila?.email ?? fila?.email_alt ?? null;
}

export { firmaDe };
