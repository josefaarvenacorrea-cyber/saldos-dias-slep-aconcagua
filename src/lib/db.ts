import 'server-only';
import { neon } from '@neondatabase/serverless';

// En Vercel se usa Neon (Postgres). En el computador, sin DATABASE_URL, se usa PGlite
// (Postgres en un archivo local), solo para desarrollo y pruebas.

export type Paso = { texto: string; params?: unknown[] };
type Fila = Record<string, unknown>;
interface Motor {
  consulta(texto: string, params?: unknown[]): Promise<Fila[]>;
  transaccion(pasos: Paso[]): Promise<void>;
}

const ESQUEMA = `
create table if not exists config (
  clave text primary key,
  valor text not null
);
create table if not exists cargas (
  id serial primary key,
  tipo text not null check (tipo in ('dias', 'descansos', 'dotacion')),
  archivo text not null,
  subida_por text not null,
  subida_en timestamptz not null default now(),
  activa boolean not null default false,
  resumen jsonb not null default '{}'::jsonb,
  alertas jsonb not null default '[]'::jsonb
);
create unique index if not exists cargas_una_activa_por_tipo on cargas (tipo) where activa;
create table if not exists registros (
  carga_id integer not null references cargas(id) on delete cascade,
  rut text not null,
  datos jsonb not null,
  primary key (carga_id, rut)
);
create index if not exists registros_por_rut on registros (rut);
create table if not exists usuarios (
  id serial primary key,
  rut text unique,
  nombre text,
  email text unique,
  email_alt text,
  email_manual boolean not null default false,
  clave_hash text,
  debe_cambiar boolean not null default true,
  rol text not null default 'funcionario' check (rol in ('funcionario', 'admin')),
  intentos_fallidos integer not null default 0,
  bloqueado_hasta timestamptz,
  deshabilitado boolean not null default false,
  vigente boolean not null default true,
  version_sesion integer not null default 1,
  ultimo_ingreso timestamptz,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists usuarios_por_email_alt on usuarios (email_alt);
create table if not exists auditoria (
  id bigserial primary key,
  en timestamptz not null default now(),
  actor text,
  accion text not null,
  detalle jsonb
);
alter table usuarios add column if not exists jefatura_rut text;
create table if not exists firmas (
  usuario_id integer primary key references usuarios(id) on delete cascade,
  imagen text not null,
  guardada_en timestamptz not null default now()
);
create table if not exists firmas_estampadas (
  hash text primary key,
  imagen text not null,
  guardada_en timestamptz not null default now()
);
create table if not exists postergaciones (
  id serial primary key,
  codigo text unique not null,
  anio integer not null,
  rut text not null,
  jefatura_rut text,
  ficha jsonb not null default '{}'::jsonb,
  dias_solicitados numeric(5,1) not null,
  fecha_inicio date,
  dias_acumular numeric(5,1),
  estado text not null default 'pendiente_jefatura'
    check (estado in ('pendiente_jefatura', 'pendiente_funcionario', 'completa', 'sin_postergacion', 'desistida')),
  firma_solicitud jsonb,
  firma_jefatura jsonb,
  firma_aceptacion jsonb,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now()
);
create table if not exists permisos (
  id serial primary key,
  codigo text unique not null,
  rut text not null,
  jefatura_rut text,
  ficha jsonb not null default '{}'::jsonb,
  tipo text not null check (tipo in ('feriado', 'goce', 'compensatorio', 'interferiado', 'otros')),
  causal text,
  detalle text,
  certificado text,
  dias jsonb not null default '[]'::jsonb,
  recuperacion jsonb,
  total_dias numeric(5,1) not null default 0,
  hora_desde text,
  hora_hasta text,
  total_minutos integer not null default 0,
  estado text not null default 'pendiente_jefatura'
    check (estado in ('pendiente_jefatura', 'autorizado', 'rechazado', 'firmado_docdigital')),
  firma_solicitud jsonb,
  firma_jefatura jsonb,
  docdigital jsonb,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now()
);
create index if not exists permisos_por_rut on permisos (rut);
create index if not exists permisos_por_jefatura on permisos (jefatura_rut);
create index if not exists postergaciones_por_rut on postergaciones (rut);
create index if not exists postergaciones_por_jefatura on postergaciones (jefatura_rut);
create unique index if not exists postergaciones_una_por_anio on postergaciones (rut, anio)
  where estado in ('pendiente_jefatura', 'pendiente_funcionario', 'completa');
`;

/**
 * Cambios a tablas que ya existen en producción, que `create table if not exists` no alcanza.
 * Van aparte del esquema porque pueden llevar punto y coma adentro, y cada uno tiene que poder
 * correr en cada arranque sin hacer nada la segunda vez.
 */
const MIGRACIONES = [
  // El permiso que la jefatura firmó por DocDigital y Gestión de Personas cerró en la plataforma.
  `alter table permisos add column if not exists docdigital jsonb`,
  // Saca la regla vieja de estados, que no conoce firmado_docdigital, y pone la nueva. Si ya está
  // la nueva, no toca nada. Si dos arranques corren a la vez, el segundo espera al primero, la
  // borra y la vuelve a poner, sin error.
  `do $$
   declare r record;
   begin
     for r in
       select conname from pg_constraint
        where conrelid = 'permisos'::regclass and contype = 'c'
          and pg_get_constraintdef(oid) like '%estado%'
          and pg_get_constraintdef(oid) not like '%firmado_docdigital%'
     loop
       execute format('alter table permisos drop constraint if exists %I', r.conname);
     end loop;
     if not exists (
       select 1 from pg_constraint
        where conrelid = 'permisos'::regclass and contype = 'c'
          and pg_get_constraintdef(oid) like '%firmado_docdigital%'
     ) then
       alter table permisos add constraint permisos_estado_check
         check (estado in ('pendiente_jefatura', 'autorizado', 'rechazado', 'firmado_docdigital'));
     end if;
   end
   $$`,
];

function urlBaseDeDatos(): string | undefined {
  const env = process.env;
  if (env.DATABASE_URL) return env.DATABASE_URL;
  if (env.POSTGRES_URL) return env.POSTGRES_URL;
  // La integración de Vercel puede agregar un prefijo (ej. MIPROYECTO_DATABASE_URL).
  const clave = Object.keys(env).find((k) => /_DATABASE_URL$/.test(k) && !/UNPOOLED/.test(k));
  return clave ? env[clave] : undefined;
}

const ESQUEMA_PROPIO = 'saldos_dias';

type Global = typeof globalThis & { __motorSaldos?: Promise<Motor> };

async function crearMotor(): Promise<Motor> {
  const url = urlBaseDeDatos();
  let motor: Motor;
  if (url) {
    const sql = neon(url);
    // La base de Neon puede estar compartida con otras plataformas: todas las tablas de esta
    // viven en su propio esquema para no mezclarse con tablas del mismo nombre.
    await sql.query(`create schema if not exists ${ESQUEMA_PROPIO}`);
    const fijarEsquema = () => sql.query(`set local search_path to ${ESQUEMA_PROPIO}`);
    motor = {
      consulta: async (t, p = []) => {
        const [, filas] = await sql.transaction([fijarEsquema(), sql.query(t, p)]);
        return filas as Fila[];
      },
      transaccion: async (pasos) => {
        await sql.transaction([fijarEsquema(), ...pasos.map((s) => sql.query(s.texto, s.params ?? []))]);
      },
    };
  } else {
    if (process.env.VERCEL) throw new Error('Falta conectar la base de datos (DATABASE_URL) en Vercel.');
    const paquete = '@electric-sql/pglite';
    const { PGlite } = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ paquete)) as typeof import('@electric-sql/pglite');
    const carpeta = process.env.PGLITE_DIR ?? '.datos-locales/pglite';
    const { mkdirSync } = await import('node:fs');
    mkdirSync(carpeta, { recursive: true });
    const pg = new PGlite(carpeta);
    motor = {
      consulta: async (t, p = []) => (await pg.query<Fila>(t, p)).rows,
      transaccion: async (pasos) => {
        await pg.transaction(async (tx) => {
          for (const s of pasos) await tx.query(s.texto, s.params ?? []);
        });
      },
    };
  }
  for (const sentencia of ESQUEMA.split(';').map((s) => s.trim()).filter(Boolean)) {
    await motor.consulta(sentencia);
  }
  for (const migracion of MIGRACIONES) await motor.consulta(migracion);
  return motor;
}

function motor(): Promise<Motor> {
  const g = globalThis as Global;
  g.__motorSaldos ??= crearMotor().catch((e) => {
    g.__motorSaldos = undefined;
    throw e;
  });
  return g.__motorSaldos;
}

export async function consulta<T = Fila>(texto: string, params: unknown[] = []): Promise<T[]> {
  return (await (await motor()).consulta(texto, params)) as T[];
}

export async function transaccion(pasos: Paso[]): Promise<void> {
  await (await motor()).transaccion(pasos);
}

export async function auditar(actor: string | null, accion: string, detalle?: Record<string, unknown>): Promise<void> {
  await consulta('insert into auditoria (actor, accion, detalle) values ($1, $2, $3::jsonb)', [actor, accion, JSON.stringify(detalle ?? {})]);
}
