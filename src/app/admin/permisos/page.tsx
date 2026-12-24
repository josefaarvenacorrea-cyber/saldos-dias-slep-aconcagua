import type { Metadata } from 'next';
import { Alerta } from '@/componentes/Alerta';
import { deshacerCierreDocDigital, marcarDocDigital } from '@/app/admin/acciones';
import { fechaCorta, fechaHoraChile } from '@/lib/fechas';
import { todosLosPermisos, TEXTO_ESTADO_PERMISO } from '@/lib/permisos';
import { horasTexto, nombreTipo, type TipoPermiso } from '@/lib/reglasPermisos';
import * as f from '@/lib/formato';
import { requerirAdmin } from '@/lib/sesion';

export const metadata: Metadata = { title: 'Permisos solicitados' };

const ETIQUETA = {
  pendiente_jefatura: 'etiqueta-advertencia',
  autorizado: 'etiqueta-exito',
  rechazado: 'etiqueta-neutra',
  firmado_docdigital: 'etiqueta-exito',
} as const;

// El texto general le habla al funcionario ("Esperando a tu jefatura"); aquí lo lee Gestión de Personas.
const TEXTO_ESTADO = { ...TEXTO_ESTADO_PERMISO, pendiente_jefatura: 'Esperando jefatura' };

/** Quién cerró el permiso, sin el dominio del correo para que la columna no se ensanche. */
function quienCerro(por: string): string {
  return por.split('@')[0] || por;
}

/** El código viene en la dirección: se muestra solo si tiene la forma de un código de permiso. */
function codigoSeguro(valor: string | undefined): string | null {
  const c = (valor ?? '').trim().toUpperCase();
  return /^MD-PM-[A-Z0-9]{1,12}$/.test(c) ? c : null;
}

export default async function PermisosAdmin({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; codigo?: string }>;
}) {
  await requerirAdmin();
  const [permisos, { ok, error, codigo: codigoCrudo }] = await Promise.all([todosLosPermisos(), searchParams]);
  const codigo = codigoSeguro(codigoCrudo);

  const autorizados = permisos.filter((p) => p.estado === 'autorizado');
  const porDocDigital = permisos.filter((p) => p.estado === 'firmado_docdigital');
  const pendientes = permisos.filter((p) => p.estado === 'pendiente_jefatura');
  const porTipo = new Map<TipoPermiso, number>();
  for (const p of autorizados) porTipo.set(p.tipo, (porTipo.get(p.tipo) ?? 0) + 1);

  return (
    <div className="seccion">
      <h1>Permisos solicitados</h1>
      <p className="texto-grande">
        Permisos pedidos y firmados dentro de la plataforma. Los autorizados son los que hay que reflejar en las planillas
        y en la carga de GeoVictoria.
      </p>
      <p>
        Si una jefatura firma un permiso por DocDigital, cuando te llegue el documento firmado márcalo aquí como{' '}
        <strong>Firmado por DocDigital</strong>. Así sale de los pendientes de la jefatura, el funcionario lo ve
        autorizado y su saldo lo descuenta. Power Automate no hace nada con esos permisos: regístralos tú en las
        planillas, como cualquier PDF firmado.
      </p>

      {ok === 'docdigital' && codigo ? (
        <Alerta tipo="exito" titulo={`El permiso ${codigo} quedó firmado por DocDigital`}>
          <p>Recuerda registrarlo en las planillas: Power Automate no lo va a hacer.</p>
        </Alerta>
      ) : null}
      {ok === 'deshecho' && codigo ? (
        <Alerta tipo="info" titulo={`El permiso ${codigo} volvió a esperar a la jefatura`}>
          <p>La jefatura lo vuelve a ver en sus pendientes y lo puede responder aquí o firmarlo por DocDigital.</p>
        </Alerta>
      ) : null}
      {error === 'no-pendiente' ? (
        <Alerta tipo="error" titulo="No se cambió nada">
          <p>Ese permiso ya no estaba esperando a la jefatura: puede que la jefatura lo haya respondido aquí recién.</p>
        </Alerta>
      ) : null}
      {error === 'no-docdigital' ? (
        <Alerta tipo="error" titulo="No se cambió nada">
          <p>Ese permiso no estaba marcado como firmado por DocDigital.</p>
        </Alerta>
      ) : null}

      <div className="cifras seccion">
        <div className="cifra">
          <strong>{permisos.length}</strong>
          <span>solicitudes</span>
        </div>
        <div className="cifra">
          <strong>{autorizados.length}</strong>
          <span>autorizados aquí</span>
        </div>
        <div className="cifra">
          <strong>{porDocDigital.length}</strong>
          <span>firmados por DocDigital</span>
        </div>
        <div className="cifra">
          <strong>{pendientes.length}</strong>
          <span>esperando jefatura</span>
        </div>
      </div>

      {!permisos.length ? (
        <Alerta tipo="info" titulo="Todavía no hay permisos solicitados aquí">
          <p>Van a aparecer a medida que los funcionarios los pidan en la plataforma.</p>
        </Alerta>
      ) : (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <th>Funcionario(a)</th>
                <th>Jefatura</th>
                <th>Permiso</th>
                <th>Cantidad</th>
                <th>Fechas</th>
                <th>Estado</th>
                <th>Código</th>
                <th>Firmado</th>
              </tr>
            </thead>
            <tbody>
              {permisos.map((p) => {
                const primera = p.dias[0]?.fecha ?? null;
                const ultima = p.dias[p.dias.length - 1]?.fecha ?? null;
                return (
                  <tr key={p.id}>
                    <td>
                      {p.ficha.nombre}
                      <br />
                      <span className="sub">{p.ficha.rutTexto}</span>
                    </td>
                    <td>{p.ficha.jefaturaNombre}</td>
                    <td>
                      {nombreTipo(p.tipo)}
                      {p.causal ? <span className="sub"> · {p.causal}</span> : null}
                    </td>
                    <td>
                      {p.tipo === 'compensatorio'
                        ? `${horasTexto(p.totalMinutos)} hrs (${p.horaDesde}–${p.horaHasta})`
                        : f.dias(p.totalDias)}
                    </td>
                    <td>
                      {primera ? fechaCorta(primera) : '—'}
                      {ultima && ultima !== primera ? ` al ${fechaCorta(ultima)}` : ''}
                    </td>
                    <td>
                      <span className={`etiqueta ${ETIQUETA[p.estado]}`}>{TEXTO_ESTADO[p.estado]}</span>
                    </td>
                    <td>{p.codigo}</td>
                    <td>
                      {p.estado === 'pendiente_jefatura' ? (
                        <details>
                          <summary className="boton-terciario">Firmado por DocDigital</summary>
                          <form action={marcarDocDigital} className="cierre-docdigital">
                            <input type="hidden" name="id" value={p.id} />
                            <p className="sub">Solo si ya tienes el PDF de {p.codigo} firmado por la jefatura en DocDigital.</p>
                            <button className="boton boton-chico" type="submit">
                              Sí, quedó firmado
                            </button>
                          </form>
                        </details>
                      ) : p.estado === 'firmado_docdigital' && p.docdigital ? (
                        <>
                          En DocDigital
                          <br />
                          <span className="sub">
                            Cerrado el {fechaHoraChile(p.docdigital.en)} por {quienCerro(p.docdigital.por)}
                          </span>
                          <details>
                            <summary className="boton-terciario">Deshacer</summary>
                            <form action={deshacerCierreDocDigital} className="cierre-docdigital">
                              <input type="hidden" name="id" value={p.id} />
                              <p className="sub">{p.codigo} vuelve a esperar a la jefatura, como si no se hubiera firmado.</p>
                              <button className="boton boton-secundario boton-chico" type="submit">
                                Volver a pendiente
                              </button>
                            </form>
                          </details>
                        </>
                      ) : p.firmaJefatura ? (
                        <>
                          {fechaHoraChile(p.firmaJefatura.en)}
                          <br />
                          <span className="sub">en la plataforma</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
