import type { Producto } from '@/lib/database.types'
import { escribirTalles } from '@/lib/talles'

/** Las curvas de un producto para mirar: cada talle con su cantidad debajo. */
export default function CurvasFicha({ curvas }: { curvas: Producto[] }) {
  return (
    <ul className="divide-y divide-border rounded-md border border-border text-sm">
      {curvas.map((v) => (
        <li key={v.id} className="space-y-1 px-3 py-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium">{v.curva ? `Curva ${v.curva}` : 'Talles'}</span>
            <span className="tabular text-xs text-muted-foreground">
              {v.composicion
                ? `${v.pares_caja} pares por caja · ${v.cajas ? `${v.cajas} ${v.cajas === 1 ? 'caja' : 'cajas'}` : 'sin stock'}`
                : v.pares_caja ? `Caja de ${v.pares_caja} pares a elección` : 'Pares sueltos'}
            </span>
          </div>
          {v.composicion ? (
            <div className="tabular flex flex-wrap gap-1.5">
              {v.composicion.map((c) => (
                <span key={c.talle} className="flex min-w-11 flex-col overflow-hidden rounded border border-border text-center">
                  <span className="border-b border-border bg-muted px-2 py-0.5 text-xs font-medium" title="Talle">{c.talle}</span>
                  <span className="px-2 py-0.5 text-sm" title="Cantidad de pares">{c.cantidad}</span>
                </span>
              ))}
            </div>
          ) : (
            <p className="tabular text-muted-foreground">{escribirTalles(v.talles)}</p>
          )}
        </li>
      ))}
    </ul>
  )
}
