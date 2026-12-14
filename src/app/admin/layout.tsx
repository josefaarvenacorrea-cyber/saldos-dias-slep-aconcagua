import { Marco } from '@/componentes/Marco';
import { POSTERGACION_VISIBLE } from '@/lib/postergacion';
import { requerirAdmin } from '@/lib/sesion';

// Postergaciones solo aparece cuando el proceso está abierto. La página sigue existiendo: lo
// registrado no se borra y se puede entrar por /admin/postergaciones cuando haga falta.
const ENLACES = [
  { href: '/admin', texto: 'Resumen' },
  { href: '/admin/cargas', texto: 'Cargar datos' },
  { href: '/admin/funcionarios', texto: 'Funcionarios' },
  { href: '/admin/alertas', texto: 'Alertas' },
  { href: '/admin/feriado', texto: 'Feriado por vencer' },
  { href: '/admin/permisos', texto: 'Permisos' },
  ...(POSTERGACION_VISIBLE ? [{ href: '/admin/postergaciones', texto: 'Postergaciones' }] : []),
  { href: '/admin/auditoria', texto: 'Registro de actividad' },
  { href: '/cambiar-clave', texto: 'Mi contraseña' },
];

export default async function LayoutAdmin({ children }: { children: React.ReactNode }) {
  const u = await requerirAdmin();
  return (
    <Marco usuario={u} enlaces={ENLACES}>
      <div className="contenedor">{children}</div>
    </Marco>
  );
}
