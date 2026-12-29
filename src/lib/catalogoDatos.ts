/**
 * Catalogo y notas de pedido: lecturas puntuales y escrituras. Las listas
 * (productos, fotos, notas) estan cacheadas en `useDatos.ts`; despues de
 * escribir hay que llamar al `refetch()` del recurso que corresponda.
 *
 * Las notas no se escriben con insert/update: pasan por funciones de la base
 * (010_catalogo_notas.sql) que validan permisos, precios y estado.
 */
import { imagenesProducto, productos } from '@/hooks/useDatos'
import type { DatosNota, DatosProducto, Nota, ItemNota } from './database.types'
import { supabase } from './supabase'

interface ErrorDb {
  message?: string
  code?: string
}

/**
 * Los `raise exception` de las funciones ya vienen en castellano: se muestran tal cual.
 * Cualquier otro error (red, permisos de tabla) se resume.
 */
function fallo(e: ErrorDb | null, porDefecto: string): Error {
  if (!e) return new Error(porDefecto)
  if (e.code === 'P0001' || e.code === '23502' || e.code === '42501') {
    if (e.message && !/row-level security|permission denied/i.test(e.message)) return new Error(e.message)
    return new Error('No tenés permiso para esta operación.')
  }
  if (e.code === '23505' && /productos_clave/i.test(e.message ?? '')) {
    return new Error('Ya existe un producto con esa marca, código, color, material y curva.')
  }
  if (/Failed to fetch|NetworkError/i.test(e.message ?? '')) return new Error('Sin conexión. Revisá internet e intentá de nuevo.')
  return new Error(porDefecto)
}

// ── Productos ────────────────────────────────────────────────

/** Una curva a guardar: sin `id` se crea. `cajas_antes` es el stock que mostraba la pantalla. */
export type FilaCurva = DatosProducto & { id?: string; cajas_antes: number | null }

/** Crea, cambia y quita las curvas de un producto: todo o nada (012_guardar_curvas.sql). */
export async function guardarCurvas(filas: FilaCurva[], quitadas: string[]): Promise<void> {
  const { error } = await supabase.rpc('guardar_curvas', { p_filas: filas, p_borrar: quitadas })
  if (error) throw fallo(error, 'No se pudo guardar el producto.')
  await productos.refetch()
}

/** Alta o actualizacion en bloque (importacion desde Excel): todo o nada. */
export async function importarProductos(lista: DatosProducto[]): Promise<void> {
  const { error } = await supabase.rpc('importar_productos', { p: lista })
  if (error) throw fallo(error, 'No se pudo importar el archivo.')
  await productos.refetch()
}

/** Cajas que los pedidos tienen descontadas del stock, por id de producto. */
export async function cajasEnPedidos(): Promise<Map<string, number>> {
  const total = new Map<string, number>()
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase
      .from('notas_pedido_items')
      .select('producto_id, reservadas')
      .gt('reservadas', 0)
      .order('id')
      .range(desde, desde + 999)
    if (error) throw fallo(error, 'No se pudieron revisar los pedidos.')
    for (const i of data) if (i.producto_id) total.set(i.producto_id, (total.get(i.producto_id) ?? 0) + (i.reservadas ?? 0))
    if (data.length < 1000) return total
  }
}

/** Borra un producto con todas sus curvas. */
export async function eliminarProducto(ids: string[]): Promise<void> {
  const { error } = await supabase.from('productos').delete().in('id', ids)
  if (error) throw fallo(error, 'No se pudo eliminar el producto.')
  await productos.refetch()
}

// ── Fotos del catalogo (bucket publico `catalogo`) ───────────

type ClaveFotoProducto = Pick<DatosProducto, 'marca' | 'codigo' | 'color' | 'material'>

const claveImagen = (p: ClaveFotoProducto) => ({
  marca: p.marca.trim().toLowerCase(),
  codigo: p.codigo.trim().toLowerCase(),
  color: p.color.trim().toLowerCase(),
  material: p.material.trim().toLowerCase(),
})

const mismaClave = (a: ReturnType<typeof claveImagen>, b: ReturnType<typeof claveImagen>) =>
  a.marca === b.marca && a.codigo === b.codigo && a.color === b.color && a.material === b.material

export const urlFotoProducto = (path: string): string => supabase.storage.from('catalogo').getPublicUrl(path).data.publicUrl

/** Pone, reemplaza o (con null) quita la foto de un modelo, color y material. */
export async function guardarImagen(p: ClaveFotoProducto, foto: Blob | null): Promise<void> {
  const clave = claveImagen(p)
  const anterior = imagenesProducto.get().find((i) => mismaClave(i, clave))

  if (foto === null) {
    if (!anterior) return
    const { error } = await supabase.from('producto_imagenes').delete().match(clave)
    if (error) throw fallo(error, 'No se pudo quitar la foto.')
  } else {
    const path = `${crypto.randomUUID()}.jpg`
    const subida = await supabase.storage.from('catalogo').upload(path, foto, { contentType: 'image/jpeg' })
    if (subida.error) throw new Error('No se pudo subir la foto. Revisá la conexión e intentá de nuevo.')
    const { error } = await supabase.from('producto_imagenes').upsert({ ...clave, imagen_path: path })
    if (error) {
      await supabase.storage.from('catalogo').remove([path])
      throw fallo(error, 'No se pudo guardar la foto.')
    }
  }
  // El archivo viejo ya no lo usa nadie: no se arrastra basura al bucket.
  if (anterior) await borrarArchivoSiSobra(anterior.imagen_path, clave)
  await imagenesProducto.refetch()
}

/** Quita el archivo del bucket solo si ninguna otra clave lo sigue usando (ver `copiarImagen`). */
async function borrarArchivoSiSobra(path: string, claveDeLaFoto: ReturnType<typeof claveImagen>): Promise<void> {
  const otra = imagenesProducto
    .get()
    .some((i) => i.imagen_path === path && !mismaClave(i, claveDeLaFoto))
  if (!otra) await supabase.storage.from('catalogo').remove([path])
}

/** Cuando un producto cambia de codigo, color, material o marca, su foto lo acompaña: la nueva clave apunta al mismo archivo. */
export async function copiarImagen(desde: ClaveFotoProducto, hacia: ClaveFotoProducto): Promise<void> {
  const origen = claveImagen(desde)
  const destino = claveImagen(hacia)
  const foto = imagenesProducto.get().find((i) => mismaClave(i, origen))
  if (!foto) return
  const { error } = await supabase.from('producto_imagenes').upsert({ ...destino, imagen_path: foto.imagen_path })
  if (error) throw fallo(error, 'No se pudo guardar la foto.')
  await imagenesProducto.refetch()
}

// ── Notas de pedido ──────────────────────────────────────────

export async function obtenerNota(id: string): Promise<Nota | null> {
  const { data, error } = await supabase
    .from('notas_pedido')
    .select('*, items:notas_pedido_items(producto_id, codigo, descripcion, color, material, curva, precio, cantidades, composicion, cajas, reservadas, orden)')
    .eq('id', id)
    .order('orden', { referencedTable: 'notas_pedido_items' })
    .maybeSingle()
  if (error) throw fallo(error, 'No se pudo cargar el pedido.')
  if (!data) return null
  const { items, ...cab } = data as unknown as Omit<Nota, 'items' | 'usuario'> & { items: (ItemNota & { orden: number })[] }
  return { ...cab, usuario: null, items: items.map(({ orden: _orden, ...it }) => it) }
}

/** `clave` evita duplicar la nota si se reintenta un guardado que se corto a mitad. */
export async function guardarNota(datos: DatosNota, id?: string, clave?: string): Promise<string> {
  const { data, error } = await supabase.rpc('guardar_nota_pedido', {
    p: datos,
    p_id: id ?? undefined,
    p_idempotency_key: clave ?? undefined,
  })
  if (error) throw fallo(error, 'No se pudo guardar el pedido.')
  await productos.refetch() // un pedido enviado mueve stock
  return data as string
}

export async function eliminarNota(id: string): Promise<void> {
  const { error, count } = await supabase.from('notas_pedido').delete({ count: 'exact' }).eq('id', id)
  if (error) throw fallo(error, 'No se pudo eliminar el pedido.')
  if (!count) throw new Error('No se pudo eliminar el pedido.')
  await productos.refetch()
}

export async function enviarNota(id: string): Promise<void> {
  const { error } = await supabase.rpc('enviar_nota_pedido', { p_id: id })
  if (error) throw fallo(error, 'No se pudo enviar el pedido.')
  await productos.refetch()
}

export async function devolverNota(id: string): Promise<void> {
  const { error } = await supabase.rpc('devolver_nota_pedido', { p_id: id })
  if (error) throw fallo(error, 'No se pudo devolver el pedido.')
  await productos.refetch()
}

export async function aprobarNota(id: string, descuento: number): Promise<void> {
  const { error } = await supabase.rpc('aprobar_nota_pedido', { p_id: id, p_descuento: descuento })
  if (error) throw fallo(error, 'No se pudo aprobar el pedido.')
  await productos.refetch()
}
