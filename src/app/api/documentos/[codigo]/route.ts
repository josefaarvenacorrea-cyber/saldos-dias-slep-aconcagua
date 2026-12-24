import { NextResponse } from 'next/server';
import { pdfDePermiso, pdfDePostergacion, nombreArchivo } from '@/lib/pdf/generar';
import { motivoSinVersion, versionDelParametro } from '@/lib/pdf/versiones';
import { permisoPorCodigo } from '@/lib/permisos';
import { porCodigo } from '@/lib/postergaciones';
import { usuarioActual } from '@/lib/sesion';
import { jefaturaDe } from '@/lib/jefaturas';
import { esIntegracion } from '@/lib/integracion';
import { auditar } from '@/lib/db';

/**
 * Entrega el PDF de un formulario, buscado por su código de verificación.
 *
 * Lo puede descargar el funcionario dueño, su jefatura, la administración, y los flujos de
 * Power Automate con el token del servicio. El PDF se arma al momento desde los datos congelados
 * de la solicitud, así que siempre sale igual.
 *
 * Los permisos se descargan en dos versiones, con `?firmas=1` (solo la del funcionario, para que
 * la jefatura lo firme en DocDigital) o `?firmas=2` (las dos). Cuál corresponde depende de en qué
 * va el permiso: ver versiones.ts. Sin `firmas` sale con las firmas que tenga, que es lo que
 * piden los flujos. Con `?descargar=1` el navegador lo guarda en vez de abrirlo.
 */

export async function GET(req: Request, ctx: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await ctx.params;
  const limpio = codigo.replace(/\.pdf$/i, '').toUpperCase();
  const parametros = new URL(req.url).searchParams;

  const [permiso, postergacion] = await Promise.all([permisoPorCodigo(limpio), porCodigo(limpio)]);
  const doc = permiso ?? postergacion;
  if (!doc) return NextResponse.json({ error: 'No existe ese documento.' }, { status: 404 });

  const porToken = esIntegracion(req);
  const u = porToken ? null : await usuarioActual();
  if (!porToken) {
    if (!u) return NextResponse.json({ error: 'Tienes que iniciar sesión.' }, { status: 401 });
    const esDueno = u.rut === doc.rut;
    const esJefatura = u.rut === doc.jefaturaRut;
    const esAdmin = u.rol === 'admin';
    // Una jefatura que heredó el equipo también puede verlo aunque no haya firmado ella.
    const aCargo = !esDueno && !esJefatura && !esAdmin ? (await jefaturaDe(doc.rut))?.rut === u.rut : false;
    if (!esDueno && !esJefatura && !esAdmin && !aCargo) {
      return NextResponse.json({ error: 'Este documento no es tuyo.' }, { status: 403 });
    }
  }

  const firmas = parametros.get('firmas');
  const version = firmas === null ? null : versionDelParametro(firmas);
  if (firmas !== null && !version) {
    return NextResponse.json({ error: 'El parámetro firmas tiene que ser 1 o 2.' }, { status: 400 });
  }
  if (version && !permiso) {
    return NextResponse.json({ error: 'Solo los permisos se descargan con una o con dos firmas.' }, { status: 400 });
  }
  if (permiso) {
    // El firmado por DocDigital no tiene ninguna versión aquí: el documento firmado es el de
    // DocDigital, y uno armado por la plataforma no llevaría la firma de la jefatura.
    const motivo = version
      ? motivoSinVersion(permiso.estado, version)
      : permiso.estado === 'firmado_docdigital'
        ? motivoSinVersion(permiso.estado, 'ambas')
        : null;
    if (motivo) return NextResponse.json({ error: motivo }, { status: 409 });
  }

  const pdf = permiso ? await pdfDePermiso(permiso, version ?? 'ambas') : await pdfDePostergacion(postergacion!);
  await auditar(porToken ? 'integracion' : (u?.email ?? u?.rut ?? 'usuario'), 'documento.descarga', {
    codigo: limpio,
    firmas: version ? firmas : 'todas',
  });

  const disposicion = parametros.get('descargar') === '1' ? 'attachment' : 'inline';
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${disposicion}; filename="${nombreArchivo(doc.ficha.nombre, limpio, version ?? undefined)}"`,
      'Cache-Control': 'no-store',
    },
  });
}
