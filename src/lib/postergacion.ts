import { sumarDias } from './fechas.ts';

/**
 * Período en que se puede pedir postergar el feriado legal del año al año siguiente.
 * Los días acumulados de años anteriores no entran: esos se pierden si no se usan en el año.
 * Cambiar estas fechas cada año.
 */
export const PROCESO_POSTERGACION = {
  inicio: '2026-11-19',
  fin: '2026-12-05',
  /** Hasta cuándo se sigue mostrando el aviso (después del fin dice que el proceso terminó). */
  avisoHasta: '2026-12-11',
  anioAPostergar: 2026,
  anioDestino: 2027,
  anioAcumulado: 2025,
};

export type ModoPostergacion = 'oculta' | 'en-papel' | 'en-linea';

/**
 * Qué hace la plataforma con la postergación de feriado legal. Es el único interruptor:
 *
 * - `'oculta'`    no aparece en ninguna parte. Ni aviso en Mis días, ni formulario en los
 *                 descargables, ni página de trámite, ni nada en Autorizaciones ni en el panel.
 *                 Es como quedó el proceso 2026, que se hizo completo en papel.
 * - `'en-papel'`  se avisa del proceso y se ofrece el formulario en Word, pero no se firma aquí.
 * - `'en-linea'`  se tramita completa en la plataforma, con firmas de las dos partes.
 *
 * Nada de esto toca los permisos: esos se piden, se autorizan y se archivan siempre en la
 * plataforma. Para el proceso del año que viene se cambia esta palabra y las fechas de arriba.
 *
 * Las solicitudes ya registradas no se borran nunca: quedan en la base y sus códigos se siguen
 * verificando, aunque el trámite esté oculto.
 */
export const POSTERGACION = 'oculta' as ModoPostergacion;

/** Si la postergación se muestra en alguna parte de la plataforma. */
export const POSTERGACION_VISIBLE = POSTERGACION !== 'oculta';

/** Si además se firma y se registra aquí, en vez de en papel. */
export const POSTERGACION_EN_LINEA = POSTERGACION === 'en-linea';

/** Cuántos días antes del inicio se empieza a avisar. */
const AVISO_PREVIO_DIAS = 21;

export type EtapaPostergacion = 'proximo' | 'abierto' | 'terminado';

/** 'proximo' antes de que abra, 'abierto' mientras dura, 'terminado' hasta avisoHasta y null fuera de esas fechas. */
export function etapaPostergacion(hoy: string): EtapaPostergacion | null {
  const { inicio, fin, avisoHasta } = PROCESO_POSTERGACION;
  if (hoy > avisoHasta) return null;
  if (hoy > fin) return 'terminado';
  if (hoy >= inicio) return 'abierto';
  return hoy >= sumarDias(inicio, -AVISO_PREVIO_DIAS) ? 'proximo' : null;
}

const FORMULARIO_PERMISOS = {
  archivo: '/formularios/formulario-solicitud-permisos.docx',
  titulo: 'Formulario de solicitud de permisos',
  descripcion: 'Feriado legal, días administrativos, descanso complementario, interferiado y otros permisos.',
  peso: '115 KB',
};

const FORMULARIO_POSTERGACION = {
  archivo: '/formularios/formulario-postergacion-feriado-legal.docx',
  titulo: 'Formulario de postergación de feriado legal',
  descripcion: `Para acumular días de feriado legal de ${PROCESO_POSTERGACION.anioAPostergar} para ${PROCESO_POSTERGACION.anioDestino}, según el artículo N°104 del estatuto administrativo.`,
  peso: '69 KB',
};

/**
 * Formularios que se llenan en papel. El de postergación aparece solo cuando el proceso está a la
 * vista y el trámite no se hace en línea.
 */
export const FORMULARIOS =
  POSTERGACION === 'en-papel' ? [FORMULARIO_PERMISOS, FORMULARIO_POSTERGACION] : [FORMULARIO_PERMISOS];

/** El formulario en Word de la postergación, para enlazarlo desde el trámite mismo. */
export const WORD_POSTERGACION = FORMULARIO_POSTERGACION;
