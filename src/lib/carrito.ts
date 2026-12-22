/**
 * Nota de pedido en armado. Vive fuera de las pantallas (y en localStorage)
 * para que sobreviva al pasar de catalogo a carrito y a finalizar, y a un F5.
 * Un carrito es de UNA marca: no se puede cambiar mientras tenga productos.
 * Cada carrito tiene dueño (`usuarioId`): si en el mismo equipo entra otra
 * persona, no hereda el de la anterior (lo vacia la pantalla del catalogo).
 */
import { useSyncExternalStore } from 'react'
import { claveLocal } from './app'
import type { DatosNota, ItemNota, Nota, Producto } from './database.types'
import { hoyLocal } from './format'
import { ordenarTalles } from './talles'

/**
 * Como se pide una linea: `cerrada` = caja armada (solo se eligen las cajas),
 * `caja` = el cliente arma la caja y dice cuantas iguales quiere,
 * `suelta` = pares por talle, sin cajas.
 */
export type TipoLinea = 'cerrada' | 'caja' | 'suelta'

/** Una variante (color + material + curva) del carrito. */
export interface Linea extends Omit<ItemNota, 'cantidades' | 'composicion' | 'cajas' | 'reservadas'> {
  clave: string
  tipo?: TipoLinea
  talles: string[]
  /** Por talle: los pares de UNA caja, o el total si es suelta. */
  cantidades: Record<string, string>
  cajas?: string
  /** Pares que tiene que sumar la caja (null = sin limite). */
  paresCaja?: number | null
  /** Cajas que se pueden pedir (curva cerrada), contando las que este pedido ya reservo. */
  disponibles?: number | null
}

export type Cabecera = Omit<DatosNota, 'items' | 'marca' | 'descuento'>

export interface Carrito {
  /** Si se esta editando una nota ya guardada. */
  notaId: string | null
  notaNumero: number | null
  /** Persona a la que pertenece este carrito. */
  usuarioId: string | null
  /** Evita duplicar la nota si se reintenta un guardado que se corto. */
  claveGuardado: string
  marca: string
  lineas: Linea[]
  cab: Cabecera
  descuento: string
}

export const carritoVacio = (marca = '', usuarioId: string | null = null): Carrito => ({
  notaId: null,
  notaNumero: null,
  usuarioId,
  claveGuardado: crypto.randomUUID(),
  marca,
  lineas: [],
  cab: { cliente_id: null, ruc: '', direccion: '', ciudad: '', fecha: hoyLocal(), entrega: '', forma_pago: '', vendedor: '', obs: '' },
  descuento: '',
})

export const usaCajas = (l: Pick<Linea, 'tipo'>) => l.tipo === 'cerrada' || l.tipo === 'caja'
/** Pares escritos: los de una caja, o el total si es suelta. */
export const paresPorCaja = (l: Linea) => l.talles.reduce((s, t) => s + (Number(l.cantidades[t]) || 0), 0)
export const cajasDe = (l: Linea) => (usaCajas(l) ? Number(l.cajas) || 0 : 0)
export const paresDe = (l: Linea) => paresPorCaja(l) * (usaCajas(l) ? cajasDe(l) : 1)

/** Por que la linea todavia no se puede pedir (null = esta bien). */
export function problemaDeLinea(l: Linea): string | null {
  const porCaja = paresPorCaja(l)
  if (l.tipo === 'caja' && porCaja > 0 && l.paresCaja && porCaja !== l.paresCaja) {
    return `la caja tiene ${porCaja} pares y tienen que ser ${l.paresCaja}`
  }
  if (usaCajas(l) && porCaja > 0 && cajasDe(l) === 0) return 'falta la cantidad de cajas'
  if (l.tipo === 'cerrada' && l.disponibles != null && cajasDe(l) > l.disponibles) {
    return `solo quedan ${l.disponibles} cajas`
  }
  return paresDe(l) === 0 ? 'no tiene cantidades' : null
}

/** '12,5' → 12.5, recortado a 0..100 y con 2 decimales. */
export function leerDescuento(texto: string): number {
  const n = Number(texto.replace(',', '.'))
  return Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n)) * 100) / 100 : 0
}

export function totales(c: Pick<Carrito, 'lineas' | 'descuento'>) {
  const pares = c.lineas.reduce((s, l) => s + paresDe(l), 0)
  const subtotal = c.lineas.reduce((s, l) => s + paresDe(l) * l.precio, 0)
  const rebaja = Math.round((subtotal * leerDescuento(c.descuento)) / 100)
  return { pares, subtotal, rebaja, total: subtotal - rebaja }
}

const comoTexto = (curva: ItemNota['cantidades']) => Object.fromEntries(curva.map((c) => [c.talle, String(c.cantidad)]))

export const tipoDeProducto = (p: Pick<Producto, 'composicion' | 'pares_caja'>): TipoLinea =>
  p.composicion ? 'cerrada' : p.pares_caja ? 'caja' : 'suelta'

export function lineaDeProducto(p: Producto): Linea {
  const tipo = tipoDeProducto(p)
  return {
    clave: p.id,
    producto_id: p.id,
    codigo: p.codigo,
    descripcion: p.descripcion,
    color: p.color,
    material: p.material,
    curva: p.curva,
    precio: p.precio,
    tipo,
    talles: p.talles,
    cantidades: p.composicion ? comoTexto(p.composicion) : {},
    // La caja que arma el cliente arranca en 1: lo normal es pedir una.
    cajas: tipo === 'caja' ? '1' : '',
    paresCaja: p.pares_caja,
    disponibles: tipo === 'cerrada' ? p.cajas : null,
  }
}

type EnTarjeta = Pick<Linea, 'codigo' | 'color' | 'material'>

export const mismaTarjeta = (a: EnTarjeta, b: EnTarjeta) =>
  (['codigo', 'color', 'material'] as const).every((c) => a[c].trim().toLowerCase() === b[c].trim().toLowerCase())

/** Lineas del carrito de una tarjeta del catalogo (un codigo, color y material; una por curva). */
export const lineasDeTarjeta = (c: Pick<Carrito, 'lineas'>, tarjeta: EnTarjeta) =>
  c.lineas.filter((l) => mismaTarjeta(l, tarjeta))

/** Reemplaza lo que el carrito tenia de esa tarjeta por `nuevas` (vacio = quitarla). */
export function conTarjeta(c: Carrito, marca: string, tarjeta: EnTarjeta, nuevas: Linea[]): Carrito {
  const quedan = c.lineas.filter((l) => !mismaTarjeta(l, tarjeta))
  return { ...c, marca, lineas: [...quedan, ...nuevas] }
}

export const sinLinea = (c: Carrito, clave: string): Carrito => ({
  ...c,
  lineas: c.lineas.filter((l) => l.clave !== clave),
})

/** Lineas listas para guardar: solo talles con cantidad. */
export const itemsDe = (lineas: Linea[]): ItemNota[] =>
  lineas.map((linea) => {
    const { clave: _c, talles, cantidades, tipo: _t, cajas: _n, paresCaja: _p, disponibles: _d, ...l } = linea
    const escritas = talles
      .map((talle) => ({ talle, cantidad: Number(cantidades[talle]) || 0 }))
      .filter((c) => c.cantidad > 0)
    const cajas = usaCajas(linea) ? cajasDe(linea) : null
    return {
      ...l,
      composicion: cajas === null ? null : escritas,
      cajas,
      cantidades: cajas === null ? escritas : escritas.map((c) => ({ ...c, cantidad: c.cantidad * cajas })),
    }
  })

export function carritoDeNota(nota: Nota, productos: Producto[]): Carrito {
  const lineas = nota.items.map((it, i): Linea => {
    const actual = productos.find((p) => p.id === it.producto_id)
    const { composicion, cajas, reservadas, cantidades, ...datos } = it
    // La linea guardada conserva su forma aunque el producto haya cambiado.
    const tipo: TipoLinea = !cajas || !composicion ? 'suelta' : !actual || actual.composicion ? 'cerrada' : 'caja'
    const deUnaCaja = composicion ?? cantidades
    const talles = deUnaCaja.map((c) => c.talle)
    return {
      ...datos,
      // El producto pudo haberse borrado: la linea conserva su foto de los datos.
      clave: actual?.id ?? `guardada-${i}`,
      tipo,
      talles: tipo === 'cerrada' ? talles : ordenarTalles([...(actual?.talles ?? []), ...talles]),
      cantidades: comoTexto(tipo === 'suelta' ? cantidades : deUnaCaja),
      cajas: cajas ? String(cajas) : '',
      paresCaja: tipo === 'caja' ? (actual?.pares_caja ?? null) : deUnaCaja.reduce((s, c) => s + c.cantidad, 0),
      disponibles: tipo === 'cerrada' && actual?.cajas != null ? actual.cajas + (reservadas ?? 0) : null,
    }
  })
  return {
    notaId: nota.id,
    notaNumero: nota.numero,
    usuarioId: null,
    claveGuardado: crypto.randomUUID(),
    marca: nota.marca,
    lineas,
    cab: {
      cliente_id: nota.cliente_id,
      ruc: nota.ruc,
      direccion: nota.direccion,
      ciudad: nota.ciudad,
      fecha: nota.fecha,
      entrega: nota.entrega,
      forma_pago: nota.forma_pago,
      vendedor: nota.vendedor,
      obs: nota.obs,
    },
    descuento: nota.descuento ? String(nota.descuento).replace('.', ',') : '',
  }
}

// ── Almacen ──────────────────────────────────────────────────

const CLAVE = claveLocal('carrito')
const oyentes = new Set<() => void>()

function leer(): Carrito {
  try {
    const guardado = globalThis.localStorage?.getItem(CLAVE)
    if (guardado) {
      const c = JSON.parse(guardado) as Partial<Carrito>
      const vacio = carritoVacio()
      return { ...vacio, ...c, cab: { ...vacio.cab, ...c.cab } }
    }
  } catch {
    // Un valor roto no puede dejar la app sin abrir.
  }
  return carritoVacio()
}

let actual = leer()

function guardar(): void {
  try {
    globalThis.localStorage?.setItem(CLAVE, JSON.stringify(actual))
  } catch {
    // Sin localStorage el carrito sigue funcionando, solo que no sobrevive a un F5.
  }
}

export function cambiarCarrito(cambio: (c: Carrito) => Carrito): void {
  actual = cambio(actual)
  guardar()
  oyentes.forEach((o) => o())
}

/** Vacia el carrito conservando de quien es. */
export const vaciarCarrito = () => cambiarCarrito((c) => carritoVacio('', c.usuarioId))

/** Carga una nota guardada para editarla. */
export const editarNotaEnCarrito = (nota: Nota, productos: Producto[]) =>
  cambiarCarrito((c) => ({ ...carritoDeNota(nota, productos), usuarioId: c.usuarioId }))

export function useCarrito(): Carrito {
  return useSyncExternalStore(
    (o) => {
      oyentes.add(o)
      return () => oyentes.delete(o)
    },
    () => actual,
  )
}
