import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Marco } from '@/componentes/Marco';
import { Alerta } from '@/componentes/Alerta';
import { DocumentoPermiso } from '@/componentes/DocumentoPermiso';
import { SolicitarPermiso } from '@/componentes/SolicitarPermiso';
import { fichaDe } from '@/lib/datos';
import { enlacesDe } from '@/lib/enlaces';
import { fechaHoraChile, hoyChile } from '@/lib/fechas';
import { firmaDe, fuentesDeFirma } from '@/lib/firmas';
import { imagenesDePermiso } from '@/lib/firmasEstampadas';
import { jefaturaDe } from '@/lib/jefaturas';
import { hayAlgo, menos, permisosDe, saldosDisponibles, TEXTO_ESTADO_PERMISO, type Permiso } from '@/lib/permisos';
import { enlacePdf, versionesPdf } from '@/lib/pdf/versiones';
import { horasTexto, nombreTipo, type Saldos } from '@/lib/reglasPermisos';
import * as f from '@/lib/formato';
import { requerirUsuario } from '@/lib/sesion';

export const metadata: Metadata = { title: 'Mis permisos' };

const ETIQUETA = {
  pendiente_jefatura: 'etiqueta-advertencia',
  autorizado: 'etiqueta-exito',
  rechazado: 'etiqueta-neutra',
  firmado_docdigital: 'etiqueta-exito',
} as const;

/**
 * El formulario en PDF, en la versión que corresponde a cómo va el permiso: con tu firma mientras
 * espera a la jefatura, por si ella prefiere firmarlo en DocDigital, y con las dos firmas cuando
 * ya respondió aquí.
 */
function DescargaPermiso({ p }: { p: Permiso }) {
  const [version] = versionesPdf(p.estado);
  return (
    <section className="tarjeta" style={{ marginBottom: 20 }} aria-labelledby="titulo-descarga">
      <h2 id="titulo-descarga" style={{ marginTop: 0 }}>
        Descargar el formulario
      </h2>
      {version === 'funcionario' ? (
        <>
          <p>
            Tu jefatura todavía no lo firma. Si prefiere firmarlo por DocDigital, descarga el formulario con tu firma y
            envíaselo. Cuando el documento firmado le llegue a Gestión de Personas, lo cierran aquí en la plataforma.
          </p>
          <div className="acciones" style={{ marginBottom: 12 }}>
            <a className="boton boton-primario boton-chico" href={enlacePdf(p.codigo, 'funcionario')}>
              Descargar PDF con mi firma
            </a>
          </div>
          <p className="sub" style={{ marginBottom: 0 }}>
            El PDF con las dos firmas va a estar disponible cuando tu jefatura lo firme aquí en la plataforma.
          </p>
        </>
      ) : version === 'ambas' ? (
        <>
          <p>
            {p.estado === 'autorizado'
              ? 'Tu jefatura autorizó este permiso y lo firmó en la plataforma.'
              : 'Tu jefatura no aprobó este permiso, y firmó su respuesta en la plataforma.'}
          </p>
          <div className="acciones">
            <a className="boton boton-primario boton-chico" href={enlacePdf(p.codigo, 'ambas')}>
              Descargar PDF con las dos firmas
            </a>
          </div>
        </>
      ) : (
        <p style={{ marginBottom: 0 }}>
          Tu jefatura firmó este permiso por DocDigital, así que el documento firmado es el de DocDigital. Si necesitas una
          copia, pídesela a Gestión de Personas.
        </p>
      )}
    </section>
  );
}

/** "2 días de feriado legal y 4 horas de descanso complementario", para contarlo en una frase. */
function listaSaldos(s: Saldos, siNoHayNada = 'nada'): string {
  const partes = [
    s.feriado > 0 ? `${f.dias(s.feriado)} de feriado legal` : null,
    s.goce > 0 ? `${f.dias(s.goce)} con goce de remuneraciones` : null,
    s.compensatorioMin > 0 ? `${horasTexto(s.compensatorioMin)} horas de descanso complementario` : null,
  ].filter(Boolean) as string[];
  if (!partes.length) return siNoHayNada;
  if (partes.length === 1) return partes[0];
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}

export default async function Permisos({ searchParams }: { searchParams: Promise<{ codigo?: string }> }) {
  const u = await requerirUsuario();
  if (u.rol === 'admin') redirect('/admin');

  const [ficha, mios, miFirma, jefatura, enlaces, disponible] = await Promise.all([
    fichaDe(u.rut ?? ''),
    permisosDe(u.rut ?? ''),
    firmaDe(u.id),
    jefaturaDe(u.rut ?? ''),
    enlacesDe(u.rut),
    saldosDisponibles(u.rut ?? ''),
  ]);
  const { saldos, pendientes, descontado } = disponible;
  // En las tarjetas va el saldo que de verdad tiene hoy; en el formulario, lo que puede comprometer,
  // que es ese saldo menos lo que ya está esperando firma.
  const porComprometer = menos(saldos, pendientes);
  const hayPendientes = hayAlgo(pendientes);

  const { codigo } = await searchParams;
  const abierto = codigo ? mios.find((p) => p.codigo === codigo.toUpperCase()) : null;
  // Las imágenes con que se firmó, igual que en el PDF, no las que cada uno tenga guardadas hoy.
  const firmasAbierto = abierto ? await imagenesDePermiso(abierto, fuentesDeFirma) : {};

  return (
    <Marco usuario={u} enlaces={enlaces}>
      <div className="contenedor">
        <div className="seccion">
          <h1>Mis permisos</h1>
          <p className="texto-grande">
            Solicita aquí tus permisos. Tu jefatura los autoriza en la plataforma y el formulario queda firmado por las
            dos partes, sin imprimir nada.
          </p>

          {abierto ? (
            <>
              <p>
                <Link className="boton boton-secundario boton-chico" href="/mis-dias/permisos">
                  Volver a mis permisos
                </Link>
              </p>
              <DescargaPermiso p={abierto} />
              <DocumentoPermiso p={abierto} firmas={firmasAbierto} />
            </>
          ) : (
            <>
              <div className="grilla grilla-3" style={{ marginBottom: 20 }}>
                <div className="tarjeta">
                  <h3 style={{ marginTop: 0, marginBottom: 4 }}>Feriado legal</h3>
                  <p className="saldo-cifra" style={{ margin: 0 }}>
                    {f.numero(saldos.feriado)}
                    <small>días</small>
                  </p>
                </div>
                <div className="tarjeta">
                  <h3 style={{ marginTop: 0, marginBottom: 4 }}>Con goce de remuneraciones</h3>
                  <p className="saldo-cifra" style={{ margin: 0 }}>
                    {f.numero(saldos.goce)}
                    <small>días</small>
                  </p>
                </div>
                <div className="tarjeta">
                  <h3 style={{ marginTop: 0, marginBottom: 4 }}>Descanso complementario</h3>
                  <p className="saldo-cifra" style={{ margin: 0 }}>
                    {horasTexto(saldos.compensatorioMin)}
                    <small>hrs</small>
                  </p>
                </div>
              </div>

              {hayPendientes ? (
                <Alerta tipo="info" titulo="Tienes permisos esperando la firma de tu jefatura">
                  <p>
                    {`Esperan firma ${listaSaldos(pendientes)}.`} Tu saldo de arriba todavía no los descuenta, porque un
                    permiso recién descuenta cuando queda firmado por las dos partes: si tu jefatura lo rechaza, esos
                    días siguen siendo tuyos.
                  </p>
                  <p>
                    Eso sí, no los puedes volver a pedir mientras estén pendientes. Si los autorizan, tu saldo va a
                    {` quedar en ${listaSaldos(porComprometer, 'todo en cero')}.`}
                  </p>
                </Alerta>
              ) : null}

              {descontado ? (
                <Alerta tipo="info" titulo="Estos saldos ya descuentan los permisos que te autorizaron">
                  <p>
                    Las planillas de Gestión de Personas se suben cada cierto tiempo, así que a tu saldo le restamos los
                    permisos que te autorizaron en la plataforma o por DocDigital después de la última carga. Así no se
                    descuentan dos veces cuando se sube la planilla nueva.
                  </p>
                </Alerta>
              ) : null}

              {!miFirma ? (
                <Alerta tipo="advertencia" titulo="Primero guarda tu firma">
                  <p>
                    Para firmar tus solicitudes necesitas tener tu firma guardada.{' '}
                    <Link href="/mi-firma">Guárdala en Mi firma</Link> y vuelve a esta página.
                  </p>
                </Alerta>
              ) : !jefatura ? (
                <Alerta tipo="error" titulo="No pude identificar a tu jefatura">
                  <p>
                    En la Dotación tu jefatura aparece como &laquo;{ficha.dotacion?.jefatura || 'sin dato'}&raquo;, y no
                    logré emparejarla con una persona. Avísale a Gestión de Personas para que la asigne.
                  </p>
                </Alerta>
              ) : (
                <section className="tarjeta" style={{ marginBottom: 24 }}>
                  <h2 style={{ marginTop: 0 }}>Solicitar un permiso</h2>
                  <p className="sub">
                    Lo va a responder <strong>{jefatura.nombre}</strong>.
                  </p>
                  <SolicitarPermiso saldos={porComprometer} jefaturaNombre={jefatura.nombre} hoy={hoyChile()} />
                </section>
              )}

              <h2>Mis solicitudes</h2>
              {!mios.length ? (
                <Alerta tipo="info" titulo="Todavía no has pedido permisos aquí">
                  <p>Los que solicites van a aparecer en esta lista con su estado y su formulario.</p>
                </Alerta>
              ) : (
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Permiso</th>
                      <th>Detalle</th>
                      <th>Estado</th>
                      <th>Solicitado</th>
                      <th>Formulario</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mios.map((p) => (
                      <tr key={p.id}>
                        <td>
                          {nombreTipo(p.tipo)}
                          {p.causal ? <span className="sub"> · {p.causal}</span> : null}
                        </td>
                        <td>{p.tipo === 'compensatorio' ? `${horasTexto(p.totalMinutos)} hrs` : f.dias(p.totalDias)}</td>
                        <td>
                          <span className={`etiqueta ${ETIQUETA[p.estado]}`}>{TEXTO_ESTADO_PERMISO[p.estado]}</span>
                        </td>
                        <td>{fechaHoraChile(p.creadaEn)}</td>
                        <td>
                          <Link href={`/mis-dias/permisos?codigo=${p.codigo}`}>
                            {versionesPdf(p.estado).length ? 'Ver o descargar' : 'Ver'}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}

          <p style={{ marginTop: 24 }}>
            <Link className="boton boton-secundario boton-chico" href="/mis-dias">
              Volver a Mis días
            </Link>
          </p>
        </div>
      </div>
    </Marco>
  );
}
