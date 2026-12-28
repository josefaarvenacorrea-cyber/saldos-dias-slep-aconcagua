import 'server-only';
import { auditar, consulta } from './db.ts';
import { hashDeImagen, type FuentesDeFirma } from './firmasEstampadas.ts';

/**
 * La firma que cada persona guarda una vez en su cuenta, dibujada o subida como imagen.
 * Nunca se estampa sola: se aplica solo cuando la persona dueña de la cuenta confirma la acción,
 * y de ese acto queda registro aparte, en la propia solicitud.
 *
 * Al estamparla se guarda además una copia de la imagen en firmas_estampadas, y el acto lleva su
 * hash. Así lo ya firmado no cambia si la persona cambia o borra su firma después.
 */

/** Un PNG o JPG como data URL. El canvas de firma queda muy por debajo de este tamaño. */
const LARGO_MAXIMO = 400_000;
const FORMATO = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;

export function problemaConFirma(imagen: string): string | null {
  if (!imagen) return 'No recibí ninguna firma.';
  if (!FORMATO.test(imagen)) return 'La firma debe ser una imagen PNG o JPG.';
  if (imagen.length > LARGO_MAXIMO) return 'La imagen es muy pesada. Usa una más liviana o dibuja tu firma.';
  return null;
}

export async function firmaDe(usuarioId: number): Promise<string | null> {
  const [fila] = await consulta<{ imagen: string }>('select imagen from firmas where usuario_id = $1', [usuarioId]);
  return fila?.imagen ?? null;
}

/**
 * La firma que una persona tiene guardada hoy, buscada por su RUT. Los documentos la usan solo
 * para lo firmado antes de que se guardara la copia de cada imagen.
 */
export async function firmaPorRut(rut: string | null): Promise<string | null> {
  if (!rut) return null;
  const [fila] = await consulta<{ imagen: string }>(
    'select f.imagen from firmas f join usuarios u on u.id = f.usuario_id where u.rut = $1',
    [rut],
  );
  return fila?.imagen ?? null;
}

/**
 * Guarda la copia de la imagen que se está estampando y devuelve su hash, que queda en el acto de
 * firma. Si esa misma imagen ya firmó otro documento, no se guarda dos veces.
 */
export async function estamparFirma(imagen: string): Promise<string> {
  const hash = hashDeImagen(imagen);
  await consulta('insert into firmas_estampadas (hash, imagen) values ($1, $2) on conflict (hash) do nothing', [
    hash,
    imagen,
  ]);
  return hash;
}

/** La imagen tal como se estampó, buscada por su hash. */
export async function firmaEstampada(hash: string): Promise<string | null> {
  const [fila] = await consulta<{ imagen: string }>('select imagen from firmas_estampadas where hash = $1', [hash]);
  return fila?.imagen ?? null;
}

/** De dónde sacan las imágenes el PDF y la vista del formulario (ver firmasEstampadas.ts). */
export const fuentesDeFirma: FuentesDeFirma = { estampada: firmaEstampada, actual: firmaPorRut };

export async function guardarFirma(usuarioId: number, actor: string, imagen: string): Promise<void> {
  await consulta(
    `insert into firmas (usuario_id, imagen) values ($1, $2)
     on conflict (usuario_id) do update set imagen = excluded.imagen, guardada_en = now()`,
    [usuarioId, imagen],
  );
  await auditar(actor, 'firma.guardada', { bytes: imagen.length });
}

export async function borrarFirma(usuarioId: number, actor: string): Promise<void> {
  await consulta('delete from firmas where usuario_id = $1', [usuarioId]);
  await auditar(actor, 'firma.borrada');
}
