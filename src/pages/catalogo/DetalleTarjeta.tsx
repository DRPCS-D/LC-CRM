import { ImageOff, Pencil, ShoppingCart } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { VisorImagen } from '@/components/VisorImagen'
import type { Tarjeta } from '@/lib/catalogo'
import { formatGs } from '@/lib/format'
import { escribirTalles } from '@/lib/talles'

/**
 * Toda la información de una tarjeta del catálogo, para mirar antes de pedir.
 * El proveedor no se muestra a propósito.
 */
export default function DetalleTarjeta({
  tarjeta,
  foto,
  enCarrito,
  onAgregar,
  onCerrar,
}: {
  tarjeta: Tarjeta
  foto: string | undefined
  /** Pares de esta tarjeta que ya están en el carrito. */
  enCarrito: number
  onAgregar: () => void
  onCerrar: () => void
}) {
  const [visor, setVisor] = useState(false)
  const p = tarjeta.variantes[0]

  return (
    <>
      <Modal
        abierto
        titulo={`${tarjeta.codigo} — ${tarjeta.descripcion}`}
        descripcion={[tarjeta.marca, tarjeta.color || 'Color único', tarjeta.material].filter(Boolean).join(' · ')}
        onCerrar={onCerrar}
        ancho="max-w-5xl"
        footer={
          <>
            <Button variant="outline" onClick={onCerrar}>Volver</Button>
            <Button onClick={onAgregar}>
              {enCarrito > 0 ? <><Pencil /> Editar cantidades</> : <><ShoppingCart /> Agregar al carrito</>}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-2">
          {foto ? (
            <button type="button" onClick={() => setVisor(true)} className="aspect-square cursor-zoom-in self-start overflow-hidden rounded-md border border-border bg-white" aria-label="Ampliar foto">
              <img src={foto} alt={`${tarjeta.descripcion} ${tarjeta.color} ${tarjeta.material}`} className="size-full object-contain" />
            </button>
          ) : (
            <div className="flex aspect-square items-center justify-center self-start rounded-md border border-border bg-white">
              <ImageOff className="size-8 text-neutral-300" aria-label="Sin foto" />
            </div>
          )}

          <div className="space-y-4">
            <div>
              <p className="tabular text-xl font-semibold text-foreground">{formatGs(p.precio)}</p>
              <p className="text-xs text-muted-foreground">por par{enCarrito > 0 && ` · ${enCarrito} pares en el carrito`}</p>
            </div>
            {p.detalle && <p className="whitespace-pre-wrap break-words text-sm text-foreground">{p.detalle}</p>}
            <ul className="divide-y divide-border rounded-md border border-border text-sm">
              {tarjeta.variantes.map((v) => (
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
                        <span key={c.talle} className="rounded border border-border px-2 py-0.5 text-xs">
                          {c.talle} <span className="text-muted-foreground">× {c.cantidad}</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="tabular text-muted-foreground">{escribirTalles(v.talles)}</p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Modal>

      <VisorImagen src={visor ? (foto ?? null) : null} alt={`${tarjeta.codigo} ${tarjeta.descripcion}`} onCerrar={() => setVisor(false)} />
    </>
  )
}
