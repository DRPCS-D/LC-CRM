/**
 * Tipos de la base, escritos a mano.
 *
 * Se mantienen a mano y no generados porque afinan cosas que el generador no
 * puede saber -- que `rol` es una union y no un string suelto -- y porque
 * llevan los comentarios que explican para que sirve cada campo.
 *
 * El riesgo es que una migracion los deje desactualizados en silencio. Si el
 * proyecto crece, conviene generar los tipos reales con `npm run tipos` y
 * agregar al final de este archivo un chequeo que compare los NOMBRES de las
 * columnas contra `database.generated.ts`: asi una columna renombrada rompe
 * el build en vez de fallar en produccion.
 */

/**
 * Los tres niveles del sistema, los tres globales (ver 002_rls.sql):
 *   · admin      — todo. Es el nivel maximo.
 *   · supervisor — ve todo, no edita ni borra (el "AdminL" de la app vieja).
 *   · vendedor   — carga y ve solo lo suyo.
 *   · cobrador   — solo informes de visita, y solo los suyos.
 */
export type Rol = 'admin' | 'supervisor' | 'vendedor' | 'cobrador'

export const ROL_LABEL: Record<Rol, string> = {
  admin: 'Administrador',
  supervisor: 'Supervisor',
  vendedor: 'Vendedor',
  cobrador: 'Cobrador',
}

export const ROL_DESCRIPCION: Record<Rol, string> = {
  admin: 'Acceso completo: carga, edita y borra todo, y gestiona usuarios.',
  supervisor: 'Ve todo (pedidos, informes, reportes y usuarios), pero no edita ni borra.',
  vendedor: 'Carga pedidos e informes y ve solo los suyos.',
  cobrador: 'Carga informes de visita y ve solo los suyos. No ve pedidos.',
}

export const ROLES: readonly Rol[] = ['vendedor', 'cobrador', 'supervisor', 'admin']

/** Perfil de una persona. Comparte el `id` con su cuenta de `auth.users`. */
export interface Usuario {
  id: string
  /** Lo que se escribe en el login. */
  username: string
  nombre: string
  /** Email INTERNO de Auth (`<username>@lc-crm.local`). No se muestra. */
  email: string
  rol: Rol
  /** La baja. La cuenta sigue existiendo, pero la RLS deja de devolverle datos. */
  activo: boolean
  /** Ruta en el bucket publico `avatares`. */
  foto_path: string | null
  created_at: string
  updated_at: string
}

/** Lo que se trae de `usuarios` embebido en un pedido o informe. */
export interface UsuarioResumen {
  username: string
  nombre: string
  foto_path: string | null
  rol: Rol
}

export interface Cliente {
  id: string
  /** Identificador de negocio. Unico sin importar mayusculas. */
  codigo: string
  razon_social: string
  nombre_fantasia: string | null
  ciudad: string | null
  zona: string | null
  /** Ubicacion de la ultima visita (la actualiza `guardar_informe`). */
  lat: number | null
  lng: number | null
  created_at: string
  updated_at: string
}

export type ClienteInput = Pick<
  Cliente,
  'codigo' | 'razon_social' | 'nombre_fantasia' | 'ciudad' | 'zona'
>

export const TIPOS_PEDIDO = ['SHOW ROOM', 'STOCK', 'MALETEO'] as const
export type TipoPedido = (typeof TIPOS_PEDIDO)[number]

export interface Pedido {
  id: string
  /** La "Fecha Carga". La pone la base, no el navegador. */
  created_at: string
  updated_at: string
  cliente_id: string | null
  /** Foto del cliente al momento de guardar (la completa un trigger). */
  cliente_nombre: string | null
  cliente_codigo: string | null
  ciudad: string | null
  zona: string | null
  nro_orden: string
  /** Solo digitos, sin ceros a la izquierda: para detectar duplicados. */
  nro_orden_norm: string | null
  tipo: TipoPedido | null
  marca: string | null
  total_pares: number | null
  total_precio: number | null
  obs: string | null
  /** Ruta en el bucket privado `pedidos`. */
  imagen_path: string | null
  usuario_id: string | null
  idempotency_key: string | null
  // Heredados del Sheet (la app ya no los captura)
  ruc: string | null
  nro_pedido: string | null
  entrega: string | null
  direccion: string | null
  forma_pago: string | null
  legacy_id: string | null
  legacy_usuario: string | null
  usuario: UsuarioResumen | null
}

/** Lo que manda la app al crear o editar un pedido. El resto lo decide la base. */
export type PedidoInput = Pick<
  Pedido,
  'cliente_id' | 'nro_orden' | 'tipo' | 'marca' | 'total_pares' | 'total_precio' | 'obs' | 'imagen_path'
>

export interface Informe {
  id: string
  created_at: string
  updated_at: string
  cliente_id: string | null
  cliente_nombre: string | null
  cliente_codigo: string | null
  ciudad: string | null
  zona: string | null
  comentario: string | null
  /** La ubicacion no se edita nunca: es la prueba de la visita. */
  lat: number
  lng: number
  /** Foto opcional de la visita (bucket `pedidos`, carpeta `<usuario>/informes/`). */
  imagen_path: string | null
  usuario_id: string | null
  legacy_id: string | null
  legacy_usuario: string | null
  usuario: UsuarioResumen | null
}

/** Lo que devuelve `muro_publicaciones()`: solo los datos que se muestran de una visita con foto. */
export type PublicacionMuro = Pick<
  Informe,
  'id' | 'created_at' | 'cliente_nombre' | 'ciudad' | 'comentario' | 'lat' | 'lng' | 'imagen_path' | 'usuario_id' | 'legacy_usuario' | 'usuario'
>

/** Muro: me gusta y comentarios. */
export interface InformeLike {
  informe_id: string
  usuario_id: string
  created_at: string
  usuario: UsuarioResumen | null
}

export interface InformeComentario {
  id: string
  informe_id: string
  usuario_id: string
  texto: string
  created_at: string
  usuario: UsuarioResumen | null
}

// ─────────────────────────────────────────────────────────────
// Catálogo y notas de pedido (010_catalogo_notas.sql)
// ─────────────────────────────────────────────────────────────

export interface DatosProducto {
  codigo: string
  descripcion: string
  marca: string
  /** '' si no se cargó. Una marca puede venir de varios. */
  proveedor: string
  /** Descripción larga ('' si no tiene). */
  detalle: string
  color: string
  material: string
  talles: string[]
  precio: number
  /** Nombre de la curva ('' si no tiene): distingue varias del mismo modelo, color y material. */
  curva: string
  /** Curva cerrada: cuantos pares de cada talle trae la caja. null = la arma el cliente. */
  composicion: CantidadTalle[] | null
  /** Total de pares por caja. En curva libre, null = pares sueltos. */
  pares_caja: number | null
  /** Cajas disponibles (solo curva cerrada). */
  cajas: number | null
}

/** Un producto es marca + código + color + material, con un precio. */
export interface Producto extends DatosProducto {
  id: string
}

export interface CantidadTalle {
  talle: string
  cantidad: number
}

export interface ItemNota {
  producto_id: string | null
  codigo: string
  descripcion: string
  color: string
  material: string
  precio: number
  /** Total de pares por talle (ya multiplicado por las cajas). */
  cantidades: CantidadTalle[]
  curva: string
  /** Lo que trae UNA caja; null en pares sueltos. */
  composicion: CantidadTalle[] | null
  cajas: number | null
  /** Cajas que este pedido ya tiene descontadas del stock. Lo pone la base. */
  reservadas?: number
}

/** Lo que manda la app al guardar una nota (el servidor resuelve precio y datos del cliente). */
export interface DatosNota {
  cliente_id: string | null
  ruc: string
  direccion: string
  ciudad: string
  /** aaaa-mm-dd */
  fecha: string
  entrega: string
  forma_pago: string
  vendedor: string
  marca: string
  obs: string
  /** Porcentaje sobre el total, 0 a 100. Solo lo cambia el admin. */
  descuento: number
  items: ItemNota[]
}

export type EstadoNota = 'borrador' | 'enviado' | 'aprobado'

export interface ResumenNota {
  id: string
  numero: number
  estado: EstadoNota
  fecha: string
  usuario_id: string | null
  cliente_id: string | null
  cliente_nombre: string
  marca: string
  total_pares: number
  subtotal: number
  descuento: number
  total: number
  usuario: UsuarioResumen | null
}

export interface Nota extends ResumenNota {
  cliente_codigo: string | null
  ruc: string
  direccion: string
  ciudad: string
  entrega: string
  forma_pago: string
  vendedor: string
  obs: string
  items: ItemNota[]
}

/** Quien cargo un pedido o informe, incluido el caso migrado sin cuenta. */
export function autorDe(r: { usuario: UsuarioResumen | null; legacy_usuario: string | null }): string {
  return r.usuario?.username ?? r.legacy_usuario ?? '—'
}
