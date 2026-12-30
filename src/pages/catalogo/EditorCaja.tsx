import { Plus, X } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { escribirCurva, leerCurva } from '@/lib/talles'

/**
 * Armado de la caja de una curva cerrada: talle + cantidad, y cada par queda como
 * una ficha. El valor es el mismo texto del Excel ('34/1 35/2').
 */
export default function EditorCaja({ valor, onCambiar }: { valor: string; onCambiar: (nuevo: string) => void }) {
  const [talle, setTalle] = useState('')
  const [cantidad, setCantidad] = useState('')
  const campoTalle = useRef<HTMLInputElement>(null)
  const campoCantidad = useRef<HTMLInputElement>(null)
  const caja = leerCurva(valor) ?? []
  const total = caja.reduce((s, c) => s + c.cantidad, 0)

  /** Un talle que ya estaba reemplaza su cantidad. */
  const poner = (nuevos: { talle: string; cantidad: number }[]) => onCambiar(escribirCurva([...caja, ...nuevos]))

  function agregar() {
    const t = talle.trim().toUpperCase()
    const n = Number(cantidad)
    if (!t || !n) return false
    poner([{ talle: t, cantidad: n }])
    // Lo normal es seguir con el talle siguiente: queda escrito y solo falta la cantidad.
    setTalle(/^\d+$/.test(t) ? String(Number(t) + 1) : '')
    setCantidad('')
    return true
  }

  // Enter agrega el talle; no tiene que guardar el producto.
  function alEnter(e: KeyboardEvent) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const pegada = leerCurva(talle)
    if (!cantidad && pegada?.length) {
      poner(pegada)
      setTalle('')
    } else if (agregar()) {
      ;(/^\d+$/.test(talle.trim()) ? campoCantidad : campoTalle).current?.focus()
    } else {
      ;(talle.trim() ? campoCantidad : campoTalle).current?.focus()
    }
  }

  return (
    <div
      className="min-w-0 space-y-2"
      // Al salir del editor (p. ej. a "Guardar") no se pierde lo que quedo escrito.
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) agregar()
      }}
    >
      <div className="flex gap-2">
        <Input ref={campoTalle} className="min-w-0 flex-1 sm:max-w-40" aria-label="Talle" placeholder="Talle" value={talle} onChange={(e) => setTalle(e.target.value)} onKeyDown={alEnter} />
        <Input
          ref={campoCantidad}
          className="min-w-0 flex-1 sm:max-w-40"
          aria-label="Cantidad"
          placeholder="Cantidad"
          inputMode="numeric"
          value={cantidad}
          onChange={(e) => setCantidad(e.target.value.replace(/\D/g, '').slice(0, 4))}
          onKeyDown={alEnter}
        />
        <Button type="button" variant="outline" className="shrink-0" onClick={() => agregar() && campoCantidad.current?.focus()}>
          <Plus /> Agregar
        </Button>
      </div>

      {caja.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Talles de la caja">
          {caja.map((c) => (
            <li key={c.talle} className="tabular relative overflow-hidden rounded border border-border text-center">
              <button
                type="button"
                className="flex min-w-14 flex-col hover:bg-muted"
                aria-label={`Editar talle ${c.talle}`}
                onClick={() => {
                  setTalle(c.talle)
                  setCantidad(String(c.cantidad))
                  campoCantidad.current?.focus()
                }}
              >
                <span className="w-full border-b border-border bg-muted py-0.5 pl-2 pr-5 text-xs font-medium" title="Talle">{c.talle}</span>
                <span className="w-full px-2 py-0.5 text-sm" title="Cantidad de pares">{c.cantidad}</span>
              </button>
              <button
                type="button"
                className="absolute right-0 top-0 p-1 text-muted-foreground hover:text-destructive"
                aria-label={`Quitar talle ${c.talle}`}
                onClick={() => onCambiar(escribirCurva(caja.filter((x) => x.talle !== c.talle)))}
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-muted-foreground">
        {total ? `${total} pares por caja` : 'Escribí el talle y la cantidad, y presioná Enter.'}
      </p>
    </div>
  )
}
