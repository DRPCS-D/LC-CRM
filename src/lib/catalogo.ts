/** Una tarjeta del catalogo por codigo y color; los materiales (con su precio) son variantes. */
import type { Producto } from './database.types'

export const claveFoto = (p: { marca: string; codigo: string; color: string }) =>
  [p.marca, p.codigo, p.color].map((s) => s.trim().toLowerCase()).join('|')

export interface Tarjeta {
  marca: string
  codigo: string
  color: string
  descripcion: string
  variantes: Producto[]
}

export function agruparTarjetas(productos: Producto[], marca: string): Tarjeta[] {
  const tarjetas = new Map<string, Tarjeta>()
  for (const p of productos) {
    if (p.marca !== marca) continue
    const k = claveFoto(p)
    const t = tarjetas.get(k)
    if (t) t.variantes.push(p)
    else tarjetas.set(k, { marca, codigo: p.codigo, color: p.color, descripcion: p.descripcion, variantes: [p] })
  }
  return [...tarjetas.values()]
}

export const nombreVariante = (v: { color: string; material: string; curva?: string }) =>
  [v.color, v.material, v.curva && `Curva ${v.curva}`].filter(Boolean).join(' · ') || 'Único'
