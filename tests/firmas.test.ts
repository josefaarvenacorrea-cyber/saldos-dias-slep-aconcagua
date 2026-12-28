import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hashDeImagen,
  imagenDelActo,
  imagenesDePermiso,
  imagenesDePostergacion,
  type FuentesDeFirma,
} from '../src/lib/firmasEstampadas.ts';
import { formatearRut } from '../src/lib/rut.ts';
import type { ActoFirma } from '../src/lib/postergaciones.ts';

// Las mismas personas ficticias de scripts/crear-datos-prueba.ts.
type Persona = { rut: string; nombre: string };
const ANA: Persona = { rut: '11111111', nombre: 'Ana Prueba Ficticia' };
const BRUNO: Persona = { rut: '22222222', nombre: 'Bruno Ejemplo Demo' };
const CARLA: Persona = { rut: '15555555', nombre: 'Carla Muestra Test' };

/** Una imagen de firma de mentira, con la forma de las que se guardan (data URL). */
const img = (texto: string) => `data:image/png;base64,${Buffer.from(texto).toString('base64')}`;

/**
 * Una base de mentira con lo justo: la firma que cada persona tiene guardada en Mi firma, por RUT,
 * y las copias de lo que se estampó, por hash. `firmar` hace lo mismo que actoDe al firmar.
 */
function baseDePrueba() {
  const guardadas = new Map<string, string>();
  const estampadas = new Map<string, string>();
  let consultasFirmaDeHoy = 0;
  const fuentes: FuentesDeFirma = {
    estampada: async (hash) => estampadas.get(hash) ?? null,
    actual: async (rut) => {
      consultasFirmaDeHoy++;
      return rut ? (guardadas.get(rut) ?? null) : null;
    },
  };
  return {
    fuentes,
    estampadas,
    get consultasFirmaDeHoy() {
      return consultasFirmaDeHoy;
    },
    guardar: (p: Persona, imagen: string) => void guardadas.set(p.rut, imagen),
    borrar: (p: Persona) => void guardadas.delete(p.rut),
    firmar(p: Persona): ActoFirma {
      const imagen = guardadas.get(p.rut);
      if (!imagen) throw new Error('Primero tienes que guardar tu firma en Mi firma.');
      const hash = hashDeImagen(imagen);
      if (!estampadas.has(hash)) estampadas.set(hash, imagen);
      return { nombre: p.nombre, rut: formatearRut(p.rut), en: '2026-12-01T13:00:00.000Z', ip: '192.0.2.10', hashImagen: hash };
    },
  };
}

/** Un acto de firma de antes de que se guardara la imagen: sin hash. */
function actoAntiguo(p: Persona): ActoFirma {
  return { nombre: p.nombre, rut: formatearRut(p.rut), en: '2026-11-20T13:00:00.000Z', ip: '192.0.2.10' };
}

type PermisoFirmado = Parameters<typeof imagenesDePermiso>[0];
type PostergacionFirmada = Parameters<typeof imagenesDePostergacion>[0];

test('Firmas: cambiar o borrar la firma después no altera un permiso ya firmado', async () => {
  const b = baseDePrueba();
  b.guardar(ANA, img('Ana, primera firma'));
  b.guardar(BRUNO, img('Bruno, primera firma'));

  // Ana pide el permiso y firma; mientras espera, el espacio de la jefatura va sin imagen.
  const permiso: PermisoFirmado = { rut: ANA.rut, jefaturaRut: BRUNO.rut, firmaSolicitud: b.firmar(ANA), firmaJefatura: null };
  assert.deepEqual(await imagenesDePermiso(permiso, b.fuentes), { solicitud: img('Ana, primera firma'), jefatura: null });

  // Bruno, su jefatura, lo autoriza y firma.
  permiso.firmaJefatura = b.firmar(BRUNO);
  const firmado = await imagenesDePermiso(permiso, b.fuentes);
  assert.deepEqual(firmado, { solicitud: img('Ana, primera firma'), jefatura: img('Bruno, primera firma') });

  // Después Ana cambia su firma y Bruno borra la suya: el permiso sigue con las imágenes con que se firmó.
  b.guardar(ANA, img('Ana, firma nueva'));
  b.borrar(BRUNO);
  assert.deepEqual(await imagenesDePermiso(permiso, b.fuentes), firmado);
  // Ni siquiera se mira la firma de hoy, así que no hay cómo se cuele en lo ya firmado.
  assert.equal(b.consultasFirmaDeHoy, 0);

  // La versión para firmar en DocDigital lleva solo la de Ana, también la de cuando firmó.
  assert.deepEqual(await imagenesDePermiso(permiso, b.fuentes, 'funcionario'), {
    solicitud: img('Ana, primera firma'),
    jefatura: null,
  });

  // Lo que Ana firme de aquí en adelante sí va con su firma nueva.
  const otro: PermisoFirmado = { rut: ANA.rut, jefaturaRut: BRUNO.rut, firmaSolicitud: b.firmar(ANA), firmaJefatura: null };
  assert.equal((await imagenesDePermiso(otro, b.fuentes)).solicitud, img('Ana, firma nueva'));
});

test('Firmas: en la postergación cada sección conserva la imagen de cuando se firmó', async () => {
  const b = baseDePrueba();
  b.guardar(CARLA, img('Carla, sección I'));
  b.guardar(BRUNO, img('Bruno, sección II'));
  const p: PostergacionFirmada = {
    rut: CARLA.rut,
    jefaturaRut: BRUNO.rut,
    firmaSolicitud: b.firmar(CARLA),
    firmaJefatura: b.firmar(BRUNO),
    firmaAceptacion: null,
  };

  // Carla cambia su firma entre la sección I y la III: cada sección queda con la suya.
  b.guardar(CARLA, img('Carla, sección III'));
  p.firmaAceptacion = b.firmar(CARLA);
  const firmada = await imagenesDePostergacion(p, b.fuentes);
  assert.deepEqual(firmada, {
    solicitud: img('Carla, sección I'),
    jefatura: img('Bruno, sección II'),
    aceptacion: img('Carla, sección III'),
  });

  // Y borrar las firmas después no cambia nada.
  b.borrar(CARLA);
  b.borrar(BRUNO);
  assert.deepEqual(await imagenesDePostergacion(p, b.fuentes), firmada);
});

test('Firmas: lo firmado antes de guardar la imagen sale con la firma de hoy, como antes', async () => {
  const b = baseDePrueba();
  b.guardar(ANA, img('Ana, firma de hoy'));
  b.guardar(BRUNO, img('Bruno, firma de hoy'));

  // Un permiso firmado antes del cambio no tiene copia: se usa la firma que cada uno tiene hoy.
  const antiguo: PermisoFirmado = {
    rut: ANA.rut,
    jefaturaRut: BRUNO.rut,
    firmaSolicitud: actoAntiguo(ANA),
    firmaJefatura: actoAntiguo(BRUNO),
  };
  assert.deepEqual(await imagenesDePermiso(antiguo, b.fuentes), {
    solicitud: img('Ana, firma de hoy'),
    jefatura: img('Bruno, firma de hoy'),
  });

  // Si la persona ya no tiene firma guardada, ese espacio sale sin imagen, igual que hasta ahora.
  b.borrar(BRUNO);
  assert.equal((await imagenesDePermiso(antiguo, b.fuentes)).jefatura, null);

  // Si el acto tiene hash pero la copia no está, también se usa la de hoy.
  const sinCopia: ActoFirma = { ...actoAntiguo(ANA), hashImagen: hashDeImagen(img('nunca se guardó')) };
  assert.equal(await imagenDelActo(sinCopia, ANA.rut, b.fuentes), img('Ana, firma de hoy'));

  // Un espacio que nadie firmó no lleva imagen, aunque la persona tenga firma guardada.
  assert.equal(await imagenDelActo(null, ANA.rut, b.fuentes), null);
});

test('Firmas: cada imagen se guarda una sola vez, aunque firme muchos documentos', () => {
  const b = baseDePrueba();
  b.guardar(ANA, img('Ana'));
  const actos = [b.firmar(ANA), b.firmar(ANA), b.firmar(ANA)];
  assert.equal(new Set(actos.map((a) => a.hashImagen)).size, 1);
  assert.equal(b.estampadas.size, 1);

  // El hash es siempre el mismo para la misma imagen, y cambia con cualquier diferencia.
  assert.match(hashDeImagen(img('Ana')), /^[0-9a-f]{64}$/);
  assert.equal(hashDeImagen(img('Ana')), hashDeImagen(img('Ana')));
  assert.notEqual(hashDeImagen(img('Ana')), hashDeImagen(img('Ana.')));
});
