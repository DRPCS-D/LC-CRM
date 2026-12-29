import { ChevronLeft, ChevronRight, ImageOff, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { VisorImagen } from '@/components/VisorImagen'
import { fotoDe } from '@/lib/catalogo'
import type { Producto } from '@/lib/database.types'
import { formatGs } from '@/lib/format'
import { escribirCurva, escribirTalles } from '@/lib/talles'

export function Dato({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="break-words text-sm text-foreground">{children || '—'}</p>
    </div>
  )
}

/**
 * Detalle de un producto (todas sus curvas), como el de un pedido: desde acá se
 * edita y se borra, y las flechas recorren la lista filtrada.
 */
export default function ProductoDetalle({
  grupo,
  lista,
  fotos,
  tapado,
  onCambiar,
  onCerrar,
  onEditar,
  onBorrar,
}: {
  grupo: Producto[]
  lista: Producto[][]
  fotos: Map<string, string>
  /** Hay una confirmación encima: las flechas no navegan. */
  tapado: boolean
  onCambiar: (g: Producto[]) => void
  onCerrar: () => void
  onEditar: () => void
  onBorrar: () => void
}) {
  const [visor, setVisor] = useState(false)
  const p = grupo[0]
  const foto = fotoDe(fotos, p)
  const indice = lista.findIndex((g) => g[0].id === p.id)
  const anterior = indice > 0 ? lista[indice - 1] : null
  const siguiente = indice >= 0 ? (lista[indice + 1] ?? null) : null

  useEffect(() => {
    if (tapado || visor) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && anterior) onCambiar(anterior)
      if (e.key === 'ArrowRight' && siguiente) onCambiar(siguiente)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [tapado, visor, anterior, siguiente, onCambiar])

  return (
    <>
      <Modal
        abierto
        titulo="Producto"
        onCerrar={onCerrar}
        ancho="max-w-3xl"
        footer={
          <>
            <div className="mr-auto flex items-center gap-1">
              <Button variant="outline" size="icon" disabled={!anterior} onClick={() => anterior && onCambiar(anterior)} aria-label="Anterior">
                <ChevronLeft />
              </Button>
              <Button variant="outline" size="icon" disabled={!siguiente} onClick={() => siguiente && onCambiar(siguiente)} aria-label="Siguiente">
                <ChevronRight />
              </Button>
            </div>
            <Button variant="outline" onClick={onBorrar}>
              <Trash2 className="text-destructive" /> Borrar
            </Button>
            <Button onClick={onEditar}>
              <Pencil /> Editar
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <button
            type="button"
            onClick={() => foto && setVisor(true)}
            className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-md border border-border bg-white"
            aria-label="Ampliar foto"
          >
            {foto ? (
              <img src={foto} alt="Foto del producto" className="size-full cursor-zoom-in object-contain" />
            ) : (
              <ImageOff className="size-8 text-neutral-300" />
            )}
          </button>

          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">{p.descripcion}</h2>
              <p className="tabular text-xs text-muted-foreground">{p.codigo}</p>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Dato label="Marca">{p.marca}</Dato>
              <Dato label="Proveedor">{p.proveedor}</Dato>
              <Dato label="Color">{p.color}</Dato>
              <Dato label="Material">{p.material}</Dato>
              <Dato label="Precio por par"><span className="tabular">{formatGs(p.precio)}</span></Dato>
            </div>
            {p.detalle && (
              <div>
                <p className="text-xs text-muted-foreground">Detalle</p>
                <p className="whitespace-pre-wrap break-words text-sm text-foreground">{p.detalle}</p>
              </div>
            )}
            <ul className="divide-y divide-border rounded-md border border-border text-sm">
              {grupo.map((c) => (
                <li key={c.id} className="space-y-1 px-3 py-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium">{c.curva ? `Curva ${c.curva}` : 'Curva'}</span>
                    <span className="tabular text-xs text-muted-foreground">
                      {c.composicion ? `${c.cajas ?? 0} ${c.cajas === 1 ? 'caja' : 'cajas'} · ${c.pares_caja} pares por caja` : c.pares_caja ? `Libre · caja de ${c.pares_caja}` : 'Libre · pares sueltos'}
                    </span>
                  </div>
                  <p className="tabular text-muted-foreground">{c.composicion ? escribirCurva(c.composicion) : escribirTalles(c.talles)}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Modal>

      <VisorImagen src={visor ? (foto ?? null) : null} alt={`${p.codigo} ${p.descripcion}`} onCerrar={() => setVisor(false)} />
    </>
  )
}
