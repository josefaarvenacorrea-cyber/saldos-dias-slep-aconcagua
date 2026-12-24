import 'server-only';
import { auditar, consulta } from './db.ts';
import { hayAlgo, menos } from './reglasPermisos.ts';
import { fichaDe } from './datos.ts';
import type { ActoFirma } from './postergaciones.ts';
import type { CausalOtros, DiaPedido, Recuperacion, Saldos, TipoPermiso } from './reglasPermisos.ts';
import type { Cursor } from './integracion.ts';

/**
 * Solicitudes de permiso del "Formulario Solicitud de Permisos": el funcionario pide y firma,
 * la jefatura autoriza o rechaza y firma, y queda emitido el formulario con las dos firmas.
 *
 * La jefatura también puede firmarlo fuera de la plataforma, en DocDigital, con el PDF que trae
 * solo la firma del funcionario. Ese documento le llega a Gestión de Personas, que lo registra a
 * mano en sus planillas y cierra el permiso aquí como firmado por DocDigital. Power Automate no
 * hace nada con esos permisos: si los procesara, quedarían registrados dos veces.
 */

export type EstadoPermiso = 'pendiente_jefatura' | 'autorizado' | 'rechazado' | 'firmado_docdigital';

/** Quién cerró en la plataforma el permiso firmado por DocDigital, cuándo y desde dónde. */
export interface CierreDocDigital {
  por: string;
  en: string;
  ip: string | null;
}

/** Copia de los datos de la persona al momento de pedir, para que el documento no cambie después. */
export interface FichaPermiso {
  nombre: string;
  rutTexto: string;
  cargo: string;
  grado: string;
  estamento: string;
  unidad: string;
  jefaturaNombre: string;
}

export interface Permiso {
  id: number;
  codigo: string;
  rut: string;
  jefaturaRut: string | null;
  ficha: FichaPermiso;
  tipo: TipoPermiso;
  causal: CausalOtros | null;
  detalle: string | null;
  certificado: string | null;
  dias: DiaPedido[];
  recuperacion: Recuperacion | null;
  totalDias: number;
  horaDesde: string | null;
  horaHasta: string | null;
  totalMinutos: number;
  estado: EstadoPermiso;
  firmaSolicitud: ActoFirma | null;
  firmaJefatura: ActoFirma | null;
  docdigital: CierreDocDigital | null;
  creadaEn: Date;
  actualizadaEn: Date;
}

type Fila = {
  id: number;
  codigo: string;
  rut: string;
  jefatura_rut: string | null;
  ficha: FichaPermiso;
  tipo: TipoPermiso;
  causal: CausalOtros | null;
  detalle: string | null;
  certificado: string | null;
  dias: DiaPedido[];
  recuperacion: Recuperacion | null;
  total_dias: string | number;
  hora_desde: string | null;
  hora_hasta: string | null;
  total_minutos: number;
  estado: EstadoPermiso;
  firma_solicitud: ActoFirma | null;
  firma_jefatura: ActoFirma | null;
  docdigital: CierreDocDigital | null;
  creada_en: string | Date;
  actualizada_en: string | Date;
};

const COLUMNAS = `id, codigo, rut, jefatura_rut, ficha, tipo, causal, detalle, certificado, dias, recuperacion,
  total_dias, hora_desde, hora_hasta, total_minutos, estado, firma_solicitud, firma_jefatura, docdigital,
  creada_en, actualizada_en`;

function desdeFila(f: Fila): Permiso {
  return {
    id: f.id,
    codigo: f.codigo,
    rut: f.rut,
    jefaturaRut: f.jefatura_rut,
    ficha: f.ficha ?? ({} as FichaPermiso),
    tipo: f.tipo,
    causal: f.causal,
    detalle: f.detalle,
    certificado: f.certificado,
    dias: Array.isArray(f.dias) ? f.dias : [],
    recuperacion: f.recuperacion ?? null,
    totalDias: Number(f.total_dias),
    horaDesde: f.hora_desde,
    horaHasta: f.hora_hasta,
    totalMinutos: Number(f.total_minutos),
    estado: f.estado,
    firmaSolicitud: f.firma_solicitud,
    firmaJefatura: f.firma_jefatura,
    docdigital: f.docdigital ?? null,
    creadaEn: new Date(f.creada_en),
    actualizadaEn: new Date(f.actualizada_en),
  };
}

function nuevoCodigo(): string {
  return `MD-PM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

/** Los días se registran de medio en medio, y nunca bajan de cero. */
const medioDia = (n: number) => Math.max(0, Math.round(n * 2) / 2);

// Se reexportan para que quien trabaje con saldos no tenga que importar de dos módulos.
export { hayAlgo, menos };

/**
 * Saldo que de verdad le queda a la persona, y lo que tiene esperando firma.
 *
 * El saldo del Excel vale al momento en que se subió la planilla. Todo permiso tramitado en la
 * plataforma después de esa carga todavía no está reflejado ahí, así que hay que descontarlo.
 *
 * Un permiso descuenta recién cuando queda firmado por las dos partes, aquí o en DocDigital:
 * mientras espera a la jefatura, los días siguen siendo de la persona, porque la jefatura todavía
 * puede rechazarlo.
 * Lo pendiente se devuelve aparte, en `pendientes`, por dos motivos: para poder decírselo a quien
 * mira su saldo, y para que al pedir un permiso nuevo se cuente como comprometido. Si no, alguien
 * podría pedir dos veces los mismos días mientras ninguno de los dos está firmado.
 */
export async function saldosDisponibles(
  rut: string,
): Promise<{ saldos: Saldos; pendientes: Saldos; descontado: boolean }> {
  const ficha = await fichaDe(rut);
  const base: Saldos = {
    feriado: ficha.dias?.feriadoLegal.saldo ?? 0,
    goce: ficha.dias?.administrativos.saldo ?? 0,
    // El saldo de descanso complementario viene en horas y acá se trabaja en minutos.
    compensatorioMin: Math.round((ficha.descansos?.saldo ?? 0) * 60),
  };

  // Cada saldo sale de su propia planilla, así que cada uno se compara con la fecha de su carga.
  const cargas = await consulta<{ tipo: string; subida_en: string | Date }>(
    "select tipo, subida_en from cargas where activa and tipo in ('dias', 'descansos')",
  );
  const fechaDe = new Map(cargas.map((c) => [c.tipo, c.subida_en]));

  const usos = await consulta<{
    tipo: TipoPermiso;
    estado: EstadoPermiso;
    dias: string;
    minutos: string;
    creada_en: string | Date;
  }>(
    `select tipo, estado, total_dias as dias, total_minutos as minutos, creada_en
       from permisos
      where rut = $1 and estado in ('pendiente_jefatura', 'autorizado', 'firmado_docdigital')`,
    [rut],
  );

  const pendientes: Saldos = { feriado: 0, goce: 0, compensatorioMin: 0 };
  let descontado = false;
  for (const u of usos) {
    const origen = u.tipo === 'compensatorio' ? 'descansos' : 'dias';
    const subida = fechaDe.get(origen);
    // Sin carga activa no hay saldo contra el cual descontar, y si el permiso es anterior a la
    // planilla, esa planilla ya lo refleja.
    if (!subida || new Date(u.creada_en) <= new Date(subida)) continue;

    const d = Number(u.dias);
    const m = Number(u.minutos);
    if (d <= 0 && m <= 0) continue;

    // Firmado por DocDigital es tan autorizado como firmado aquí: también descuenta.
    if (u.estado === 'autorizado' || u.estado === 'firmado_docdigital') {
      descontado = true;
      if (u.tipo === 'feriado') base.feriado = medioDia(base.feriado - d);
      if (u.tipo === 'goce') base.goce = medioDia(base.goce - d);
      if (u.tipo === 'compensatorio') base.compensatorioMin = Math.max(0, base.compensatorioMin - m);
    } else {
      // Todavía espera la firma de la jefatura: no descuenta, pero queda comprometido.
      if (u.tipo === 'feriado') pendientes.feriado = medioDia(pendientes.feriado + d);
      if (u.tipo === 'goce') pendientes.goce = medioDia(pendientes.goce + d);
      if (u.tipo === 'compensatorio') pendientes.compensatorioMin += m;
    }
  }

  return { saldos: base, pendientes, descontado };
}

export async function permisosDe(rut: string): Promise<Permiso[]> {
  const filas = await consulta<Fila>(`select ${COLUMNAS} from permisos where rut = $1 order by creada_en desc limit 100`, [rut]);
  return filas.map(desdeFila);
}

export async function permisoPorCodigo(codigo: string): Promise<Permiso | null> {
  const filas = await consulta<Fila>(`select ${COLUMNAS} from permisos where codigo = $1`, [codigo.trim().toUpperCase()]);
  return filas.length ? desdeFila(filas[0]) : null;
}

export async function permisoPorId(id: number): Promise<Permiso | null> {
  const filas = await consulta<Fila>(`select ${COLUMNAS} from permisos where id = $1`, [id]);
  return filas.length ? desdeFila(filas[0]) : null;
}

export async function permisosPendientesDe(rutJefatura: string): Promise<Permiso[]> {
  const filas = await consulta<Fila>(
    `select ${COLUMNAS} from permisos where jefatura_rut = $1 and estado = 'pendiente_jefatura' order by creada_en`,
    [rutJefatura],
  );
  return filas.map(desdeFila);
}

/** Los permisos que una jefatura ya respondió, aquí o en DocDigital, del más reciente al más antiguo. */
export async function permisosRespondidosPor(rutJefatura: string): Promise<Permiso[]> {
  const filas = await consulta<Fila>(
    `select ${COLUMNAS} from permisos
      where jefatura_rut = $1 and estado <> 'pendiente_jefatura'
      order by actualizada_en desc limit 100`,
    [rutJefatura],
  );
  return filas.map(desdeFila);
}

export async function todosLosPermisos(desde?: string): Promise<Permiso[]> {
  const filas = desde
    ? await consulta<Fila>(`select ${COLUMNAS} from permisos where creada_en >= $1 order by creada_en desc`, [desde])
    : await consulta<Fila>(`select ${COLUMNAS} from permisos order by creada_en desc limit 500`);
  return filas.map(desdeFila);
}

/**
 * Permisos ya resueltos por la jefatura, en orden de cuándo se resolvieron, para que los flujos de
 * Power Automate los tomen de a tandas sin repetir ni saltarse ninguno.
 */
export async function permisosResueltos(desde: Cursor | null, limite: number): Promise<Permiso[]> {
  // El orden es por fecha y después por id, así que no hay empates y el flujo no se salta ninguno
  // aunque dos permisos se resuelvan en el mismo milisegundo.
  const filas = desde
    ? await consulta<Fila>(
        `select ${COLUMNAS} from permisos
          where estado in ('autorizado', 'rechazado') and (actualizada_en, id) > ($1, $2)
          order by actualizada_en, id limit $3`,
        [desde.en, desde.id, limite],
      )
    : await consulta<Fila>(
        `select ${COLUMNAS} from permisos
          where estado in ('autorizado', 'rechazado')
          order by actualizada_en, id limit $1`,
        [limite],
      );
  return filas.map(desdeFila);
}

export async function crearPermiso(datos: {
  rut: string;
  jefaturaRut: string | null;
  ficha: FichaPermiso;
  tipo: TipoPermiso;
  causal: CausalOtros | null;
  detalle: string | null;
  certificado: string | null;
  dias: DiaPedido[];
  recuperacion: Recuperacion | null;
  totalDias: number;
  horaDesde: string | null;
  horaHasta: string | null;
  totalMinutos: number;
  firma: ActoFirma;
}): Promise<Permiso> {
  for (let intento = 0; intento < 5; intento++) {
    try {
      const filas = await consulta<Fila>(
        `insert into permisos
           (codigo, rut, jefatura_rut, ficha, tipo, causal, detalle, certificado, dias, recuperacion,
            total_dias, hora_desde, hora_hasta, total_minutos, estado, firma_solicitud)
         values ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12, $13, $14,
                 'pendiente_jefatura', $15::jsonb)
         returning ${COLUMNAS}`,
        [
          nuevoCodigo(),
          datos.rut,
          datos.jefaturaRut,
          JSON.stringify(datos.ficha),
          datos.tipo,
          datos.causal,
          datos.detalle,
          datos.certificado,
          JSON.stringify(datos.dias),
          datos.recuperacion ? JSON.stringify(datos.recuperacion) : null,
          datos.totalDias,
          datos.horaDesde,
          datos.horaHasta,
          datos.totalMinutos,
          JSON.stringify(datos.firma),
        ],
      );
      const p = desdeFila(filas[0]);
      await auditar(datos.rut, 'permiso.solicitud', { codigo: p.codigo, tipo: p.tipo, dias: p.totalDias });
      return p;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/codigo/i.test(msg) || !/unique|duplicad/i.test(msg)) throw e;
    }
  }
  throw new Error('No se pudo generar un código único para el permiso.');
}

export async function responderPermiso(id: number, autoriza: boolean, firma: ActoFirma): Promise<void> {
  const filas = await consulta<{ codigo: string }>(
    `update permisos set estado = $2, firma_jefatura = $3::jsonb, actualizada_en = now()
      where id = $1 and estado = 'pendiente_jefatura'
      returning codigo`,
    [id, autoriza ? 'autorizado' : 'rechazado', JSON.stringify(firma)],
  );
  if (!filas.length) throw new Error('Este permiso ya fue respondido.');
  await auditar(firma.rut, 'permiso.respuesta', { codigo: filas[0].codigo, autoriza });
}

/**
 * Gestión de Personas cierra un permiso que la jefatura firmó por DocDigital, cuando ya tiene el
 * documento firmado. Solo se puede mientras el permiso espera a la jefatura: si ya lo respondió
 * aquí, está firmado y registrado. Devuelve el código, o null si el permiso ya no esperaba.
 */
export async function marcarFirmadoDocDigital(id: number, cierre: CierreDocDigital): Promise<string | null> {
  const filas = await consulta<{ codigo: string; rut: string }>(
    `update permisos set estado = 'firmado_docdigital', docdigital = $2::jsonb, actualizada_en = now()
      where id = $1 and estado = 'pendiente_jefatura'
      returning codigo, rut`,
    [id, JSON.stringify(cierre)],
  );
  if (!filas.length) return null;
  await auditar(cierre.por, 'permiso.docdigital', { codigo: filas[0].codigo, funcionario: filas[0].rut });
  return filas[0].codigo;
}

/** Por si se marcó el permiso equivocado: vuelve a quedar esperando a la jefatura. */
export async function deshacerDocDigital(id: number, actor: string): Promise<string | null> {
  const filas = await consulta<{ codigo: string; rut: string }>(
    `update permisos set estado = 'pendiente_jefatura', docdigital = null, actualizada_en = now()
      where id = $1 and estado = 'firmado_docdigital'
      returning codigo, rut`,
    [id],
  );
  if (!filas.length) return null;
  await auditar(actor, 'permiso.docdigital_deshecho', { codigo: filas[0].codigo, funcionario: filas[0].rut });
  return filas[0].codigo;
}

export const TEXTO_ESTADO_PERMISO: Record<EstadoPermiso, string> = {
  pendiente_jefatura: 'Esperando a tu jefatura',
  autorizado: 'Autorizado',
  rechazado: 'Rechazado',
  firmado_docdigital: 'Autorizado por DocDigital',
};
