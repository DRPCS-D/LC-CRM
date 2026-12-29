import { ImageOff, Pencil, ShoppingCart } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { VisorImagen } from '@/components/VisorImagen'
import type { Tarjeta } from '@/lib/catalogo'
import { formatGs } from '@/lib/format'
import { escribirTalles } from '@/lib/talles'
import { Dato } from './ProductoDetalle'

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
        titulo="Producto"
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
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          {foto ? (
            <button type="button" onClick={() => setVisor(true)} className="aspect-[4/3] cursor-zoom-in self-start overflow-hidden rounded-md border border-border bg-white" aria-label="Ampliar foto">
              <img src={foto} alt={`${tarjeta.descripcion} ${tarjeta.color} ${tarjeta.material}`} className="size-full object-contain" />
            </button>
          ) : (
            <div className="flex aspect-[4/3] items-center justify-center self-start rounded-md border border-border bg-white">
              <ImageOff className="size-8 text-neutral-300" aria-label="Sin foto" />
            </div>
          )}

          <div className="space-y-4">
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
            <div>
              <h2 className="text-base font-semibold text-foreground">{tarjeta.descripcion}</h2>
              <p className="tabular text-xs text-muted-foreground">{tarjeta.codigo}</p>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Dato label="Marca">{tarjeta.marca}</Dato>
              <Dato label="Color">{tarjeta.color}</Dato>
              <Dato label="Material">{tarjeta.material}</Dato>
              <Dato label="Precio por par"><span className="tabular font-semibold">{formatGs(p.precio)}</span></Dato>
              {enCarrito > 0 && <Dato label="En el carrito"><span className="tabular">{enCarrito} pares</span></Dato>}
            </div>
            {p.detalle && (
              <div>
                <p className="text-xs text-muted-foreground">Detalle</p>
                <p className="whitespace-pre-wrap break-words text-sm text-foreground">{p.detalle}</p>
              </div>
            )}
          </div>
        </div>
      </Modal>

      <VisorImagen src={visor ? (foto ?? null) : null} alt={`${tarjeta.codigo} ${tarjeta.descripcion}`} onCerrar={() => setVisor(false)} />
    </>
  )
}
