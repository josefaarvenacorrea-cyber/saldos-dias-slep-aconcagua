import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Marco } from '@/componentes/Marco';
import { Alerta } from '@/componentes/Alerta';
import { RespuestaJefatura } from '@/componentes/RespuestaJefatura';
import { RespuestaPermiso } from '@/componentes/RespuestaPermiso';
import { ANUNCIO_PERMISOS } from '@/lib/anuncio';
import { fechaCorta, fechaHoraChile } from '@/lib/fechas';
import { firmaDe } from '@/lib/firmas';
import { POSTERGACION_EN_LINEA, POSTERGACION_VISIBLE, PROCESO_POSTERGACION } from '@/lib/postergacion';
import { permisosPendientesDe, permisosRespondidosPor, TEXTO_ESTADO_PERMISO, type Permiso } from '@/lib/permisos';
import { enlacePdf, versionesPdf } from '@/lib/pdf/versiones';
import { pendientesDeJefatura, respondidasPorJefatura, TEXTO_ESTADO } from '@/lib/postergaciones';
import { horasTexto, nombreTipo } from '@/lib/reglasPermisos';
import * as f from '@/lib/formato';
import { enlacesDe } from '@/lib/enlaces';
import { requerirUsuario } from '@/lib/sesion';

export const metadata: Metadata = { title: 'Autorizaciones' };

/** "2 días, del 01-12-2026 al 02-12-2026", "1 día, el 01-12-2026" o "3:30 hrs del 01-12-2026, de 09:00 a 12:30". */
function detalleDe(p: Permiso): string {
  if (p.tipo === 'compensatorio') {
    return `${horasTexto(p.totalMinutos)} hrs${p.dias[0] ? ` del ${fechaCorta(p.dias[0].fecha)}` : ''}, de ${p.horaDesde} a ${p.horaHasta}`;
  }
  const primera = p.dias[0]?.fecha;
  const ultima = p.dias[p.dias.length - 1]?.fecha;
  if (!primera || !ultima) return f.dias(p.totalDias);
  return primera === ultima
    ? `${f.dias(p.totalDias)}, el ${fechaCorta(primera)}`
    : `${f.dias(p.totalDias)}, del ${fechaCorta(primera)} al ${fechaCorta(ultima)}`;
}

export default async function Autorizaciones() {
  const u = await requerirUsuario();
  if (u.rol === 'admin') redirect('/admin');

  const proc = PROCESO_POSTERGACION;
  // Solo se ofrece firmar postergaciones cuando el trámite se hace en línea, y con el proceso
  // oculto no queda rastro de ellas tampoco en lo ya respondido.
  const [pendientes, respondidas, firma, enlaces, permisos, permisosRespondidos] = await Promise.all([
    POSTERGACION_EN_LINEA ? pendientesDeJefatura(u.rut ?? '') : [],
    POSTERGACION_VISIBLE ? respondidasPorJefatura(u.rut ?? '') : [],
    firmaDe(u.id),
    enlacesDe(u.rut),
    permisosPendientesDe(u.rut ?? ''),
    permisosRespondidosPor(u.rut ?? ''),
  ]);
  const totalPendiente = pendientes.length + permisos.length;

  const periodoDe = (inicio: string | null, anio: number) =>
    inicio ? `del ${fechaCorta(inicio)} al 31-12-${anio}` : `hasta el 31-12-${anio}`;

  return (
    <Marco usuario={u} enlaces={enlaces}>
      <div className="contenedor">
        <div className="seccion">
          <h1>Autorizaciones</h1>
          <p className="texto-grande">
            Solicitudes de las personas a tu cargo. Solo tienes que decidir y firmar: los datos ya vienen completos.
          </p>

          {ANUNCIO_PERMISOS ? (
            <Alerta tipo="info" titulo="Los permisos de tu equipo llegan por aquí">
              <p>
                Cada vez que alguien a tu cargo pida un permiso te va a llegar un correo con el detalle y el enlace a
                esta página. Respondes acá, firmas una sola vez, y les llega a los dos el formulario firmado por
                ambas partes, con copia a administración de personas. No tienes que imprimir ni reenviar nada.
              </p>
              {firma ? null : (
                <p>
                  Para poder responder, <Link href="/mi-firma">guarda tu firma</Link> una vez: queda guardada para
                  todas las solicitudes que vengan.
                </p>
              )}
            </Alerta>
          ) : null}

          {!firma && totalPendiente > 0 ? (
            <Alerta tipo="advertencia" titulo="Primero guarda tu firma">
              <p>
                Para responder aquí necesitas tener tu firma guardada. <Link href="/mi-firma">Guárdala en Mi firma</Link> y
                vuelve.
                {permisos.length ? ' Si prefieres aprobar los permisos firmándolos por DocDigital, no la necesitas: descarga el PDF de cada uno.' : ''}
              </p>
            </Alerta>
          ) : null}

          {!totalPendiente ? (
            <Alerta tipo="info" titulo="No tienes solicitudes pendientes">
              <p>
                {POSTERGACION_EN_LINEA
                  ? `Cuando alguien de tu equipo pida un permiso o solicite postergar su feriado legal de ${proc.anioAPostergar}, aparecerá aquí para que la respondas.`
                  : 'Cuando alguien de tu equipo pida un permiso, aparecerá aquí para que lo respondas.'}
              </p>
              {POSTERGACION_VISIBLE && !POSTERGACION_EN_LINEA ? (
                <p>
                  La postergación de feriado legal de {proc.anioAPostergar} no se tramita en la plataforma: se firma el
                  formulario en Word que te va a hacer llegar la persona que la pide.
                </p>
              ) : null}
            </Alerta>
          ) : null}

          {permisos.length ? <h2>Permisos ({permisos.length})</h2> : null}
          {permisos.map((p) => {
            const detalle = detalleDe(p);
            const nombrePermiso = `${nombreTipo(p.tipo)}${p.causal ? ` · ${p.causal}` : ''}`;
            return (
              <section className="tarjeta" key={`permiso-${p.id}`} style={{ marginBottom: 20 }}>
                <h3 style={{ marginTop: 0, marginBottom: 2 }}>{p.ficha.nombre}</h3>
                <p className="sub" style={{ marginTop: 0 }}>
                  RUN {p.ficha.rutTexto}
                  {p.ficha.cargo ? ` · ${p.ficha.cargo}` : ''}
                  {p.ficha.unidad ? ` · ${p.ficha.unidad}` : ''}
                </p>
                <ul className="desglose" style={{ marginBottom: 16 }}>
                  <li>
                    <span>Permiso</span>
                    <strong>{nombrePermiso}</strong>
                  </li>
                  <li>
                    <span>Detalle</span>
                    <strong>{detalle}</strong>
                  </li>
                  {p.certificado ? (
                    <li>
                      <span>Certificado</span>
                      <strong>{p.certificado}</strong>
                    </li>
                  ) : null}
                  <li>
                    <span>Solicitado el</span>
                    <strong>{fechaHoraChile(p.creadaEn)}</strong>
                  </li>
                </ul>
                {firma ? (
                  <RespuestaPermiso id={p.id} nombre={p.ficha.nombre} permiso={nombrePermiso} detalle={detalle} />
                ) : null}
                {/* No pide la firma guardada: quien firma en DocDigital no necesita la de la plataforma. */}
                <div className="docdigital">
                  <p>
                    <strong>¿Prefiere firmarlo por DocDigital?</strong> Descargue el formulario con la firma de{' '}
                    {p.ficha.nombre}: viene marcado «Sí», así que al firmarlo en DocDigital usted aprueba el permiso.
                    Envíelo a Gestión de Personas, que lo cierra en la plataforma cuando le llega, y no lo responda
                    también aquí, porque quedaría registrado dos veces. Si no lo aprueba, respóndalo aquí con «No
                    apruebo».
                  </p>
                  <a className="boton boton-secundario boton-chico" href={enlacePdf(p.codigo, 'funcionario')}>
                    Descargar PDF para firmar en DocDigital
                  </a>
                </div>
              </section>
            );
          })}

          {pendientes.length ? <h2>Postergaciones de feriado legal ({pendientes.length})</h2> : null}

          {pendientes.map((p) => (
            <section className="tarjeta" key={p.id} style={{ marginBottom: 20 }}>
              <h2 style={{ marginTop: 0, marginBottom: 2 }}>{p.ficha.nombre}</h2>
              <p className="sub" style={{ marginTop: 0 }}>
                RUN {p.ficha.rutTexto}
                {p.ficha.cargo ? ` · ${p.ficha.cargo}` : ''}
                {p.ficha.grado ? `, grado ${p.ficha.grado}` : ''}
                {p.ficha.unidad ? ` · ${p.ficha.unidad}` : ''}
              </p>

              <ul className="desglose" style={{ marginBottom: 16 }}>
                <li>
                  <span>Tipo de permiso</span>
                  <strong>Feriado Legal</strong>
                </li>
                <li>
                  <span>Período solicitado</span>
                  <strong>{periodoDe(p.fechaInicio, p.anio)}</strong>
                </li>
                <li>
                  <span>N° de días</span>
                  <strong>{f.dias(p.diasSolicitados)}</strong>
                </li>
                <li>
                  <span>Solicitada el</span>
                  <strong>{fechaHoraChile(p.creadaEn)}</strong>
                </li>
              </ul>

              {firma ? (
                <RespuestaJefatura
                  id={p.id}
                  nombre={p.ficha.nombre}
                  dias={f.dias(p.diasSolicitados)}
                  periodo={periodoDe(p.fechaInicio, p.anio)}
                />
              ) : null}
            </section>
          ))}

          {permisosRespondidos.length ? (
            <details className="desplegable">
              <summary>Permisos que ya respondiste ({permisosRespondidos.length})</summary>
              <div className="tabla-contenedor" style={{ marginBottom: 16 }}>
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Funcionario(a)</th>
                      <th>Permiso</th>
                      <th>Detalle</th>
                      <th>Estado</th>
                      <th>Formulario</th>
                    </tr>
                  </thead>
                  <tbody>
                    {permisosRespondidos.map((p) => (
                      <tr key={p.id}>
                        <td>{p.ficha.nombre}</td>
                        <td>
                          {nombreTipo(p.tipo)}
                          {p.causal ? <span className="sub"> · {p.causal}</span> : null}
                        </td>
                        <td>{detalleDe(p)}</td>
                        <td>{TEXTO_ESTADO_PERMISO[p.estado]}</td>
                        <td>
                          {versionesPdf(p.estado).includes('ambas') ? (
                            <a href={enlacePdf(p.codigo, 'ambas')}>PDF con las dos firmas</a>
                          ) : (
                            <span className="sub">Está en DocDigital</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ) : null}

          {respondidas.length ? (
            <details className="desplegable">
              <summary>Postergaciones que ya respondiste ({respondidas.length})</summary>
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Funcionario(a)</th>
                    <th>Días</th>
                    <th>Estado</th>
                    <th>Código</th>
                  </tr>
                </thead>
                <tbody>
                  {respondidas.map((p) => (
                    <tr key={p.id}>
                      <td>{p.ficha.nombre}</td>
                      <td>{f.dias(p.diasAcumular ?? p.diasSolicitados)}</td>
                      <td>{TEXTO_ESTADO[p.estado]}</td>
                      <td>{p.codigo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ) : null}
        </div>
      </div>
    </Marco>
  );
}
