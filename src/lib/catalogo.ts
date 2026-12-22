/**
 * Un producto en pantalla (tarjeta del catalogo, fila de la lista) es marca,
 * codigo, color y material; sus curvas son filas de `productos` que lo comparten.
 */
import type { Producto } from './database.types'

type Modelo = Pick<Producto, 'marca' | 'codigo' | 'color' | 'material'>

/** Tambien es la clave de su foto. */
export const claveModelo = (p: Modelo) => [p.marca, p.codigo, p.color, p.material].map((s) => s.trim().toLowerCase()).join('|')

/** La foto propia; si no tiene, la de otro material del mismo color. */
export function fotoDe(fotos: Map<string, string>, p: Modelo): string | undefined {
  const propia = fotos.get(claveModelo(p))
  if (propia) return propia
  const color = claveModelo({ ...p, material: '' })
  return fotos.get(color) ?? [...fotos].find(([clave]) => clave.startsWith(color))?.[1]
}

export interface Tarjeta {
  marca: string
  codigo: string
  color: string
  material: string
  descripcion: string
  /** Sus curvas. */
  variantes: Producto[]
}

export function agruparTarjetas(productos: Producto[], marca: string): Tarjeta[] {
  return agruparModelos(productos.filter((p) => p.marca === marca)).map((variantes) => {
    const { codigo, color, material, descripcion } = variantes[0]
    return { marca, codigo, color, material, descripcion, variantes }
  })
}

export const nombreVariante = (v: { color: string; material: string; curva?: string }) =>
  [v.color, v.material, v.curva && `Curva ${v.curva}`].filter(Boolean).join(' · ') || 'Único'

/** Las filas de `productos` de cada producto (una por curva), en el orden recibido. */
export function agruparModelos(productos: Producto[]): Producto[][] {
  const grupos = new Map<string, Producto[]>()
  for (const p of productos) {
    const k = claveModelo(p)
    const g = grupos.get(k)
    if (g) g.push(p)
    else grupos.set(k, [p])
  }
  return [...grupos.values()]
}
