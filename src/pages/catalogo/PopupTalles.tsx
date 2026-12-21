import { ImageOff } from 'lucide-react'
import { useState } from 'react'
import Cantidad from '@/components/Cantidad'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { cambiarCarrito, conTarjeta, lineaDeProducto, paresDe, type Linea } from '@/lib/carrito'
import type { Tarjeta } from '@/lib/catalogo'
import { formatGs } from '@/lib/format'
import { ordenarTalles } from '@/lib/talles'

/**
 * Talles disponibles de una tarjeta (codigo + color), un bloque por material.
 * Lo que se confirme reemplaza lo que el carrito tenia de esa tarjeta; con
 * todo en 0 la tarjeta sale del carrito.
 */
export default function PopupTalles({
  tarjeta,
  foto,
  existentes,
  onCerrar,
}: {
  tarjeta: Tarjeta
  foto: string | undefined
  /** Lineas que el carrito ya tiene de esta tarjeta (vacio si es nueva). */
  existentes: Linea[]
  onCerrar: () => void
}) {
  const bases = tarjeta.variantes.map(
    (v) => existentes.find((l) => l.producto_id === v.id) ?? lineaDeProducto(v),
  )
  // Lineas de un producto que ya no esta en el catalogo: se conservan tal cual.
  const huerfanas = existentes.filter((l) => !tarjeta.variantes.some((v) => v.id === l.producto_id))
  const [cantidades, setCantidades] = useState(() => bases.map((b) => ({ ...b.cantidades })))

  const lineas = bases.map((b, i): Linea => ({ ...b, cantidades: cantidades[i] }))
  const pares = lineas.reduce((s, l) => s + paresDe(l), 0)
  const total = lineas.reduce((s, l) => s + paresDe(l) * l.precio, 0)
  const enCarrito = existentes.length > 0

  function confirmar() {
    const nuevas = [...huerfanas, ...lineas.filter((l) => paresDe(l) > 0)]
    cambiarCarrito((c) => conTarjeta(c, tarjeta.marca, tarjeta.codigo, tarjeta.color, nuevas))
    onCerrar()
  }

  // Columnas: todos los talles de los materiales, en orden; una fila por material.
  const columnas = ordenarTalles(lineas.flatMap((l) => l.talles))

  return (
    <Modal
      abierto
      titulo={`${tarjeta.codigo} — ${tarjeta.descripcion}`}
      descripcion={`${tarjeta.color || 'Único color'} · cargá las cantidades por material y talle.`}
      onCerrar={onCerrar}
      ancho="max-w-5xl"
      footer={
        // Celular: el total arriba, a todo el ancho; los dos botones debajo.
        <div className="flex w-full flex-wrap items-center gap-2 sm:flex-nowrap">
          <p className="tabular order-first w-full text-center text-sm text-muted-foreground sm:order-none sm:w-auto sm:flex-1 sm:text-right">
            Total: <strong className="text-foreground">{pares} {pares === 1 ? 'par' : 'pares'}</strong> · <strong className="text-foreground">{formatGs(total)}</strong>
          </p>
          <Button variant="outline" onClick={onCerrar} className="flex-1 sm:order-first sm:flex-none">Volver al catálogo</Button>
          <Button onClick={confirmar} disabled={!enCarrito && pares === 0} className="flex-1 sm:flex-none">
            {enCarrito ? (pares === 0 && !huerfanas.length ? 'Quitar del carrito' : 'Guardar cambios') : 'Agregar al carrito'}
          </Button>
        </div>
      }
    >
      <div className="flex items-start gap-4">
        <div className="hidden size-24 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-white sm:flex">
          {foto ? <img src={foto} alt="" className="size-full object-contain" /> : <ImageOff className="size-6 text-neutral-300" />}
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-28 bg-card py-2 pr-3 text-left text-xs font-medium text-muted-foreground">Material</th>
                {columnas.map((t) => (
                  <th key={t} scope="col" className="px-1 py-2 text-center text-xs font-medium">{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lineas.map((l, i) => {
                const nombre = [tarjeta.codigo, tarjeta.color, l.material].filter(Boolean).join(' ')
                return (
                  <tr key={l.clave} className="border-t border-border" aria-label={l.material || 'Único material'}>
                    <th scope="row" className="sticky left-0 z-10 bg-card py-1.5 pr-3 text-left font-semibold">
                      {l.material || 'Único'}
                      <span className="tabular block text-[11px] font-normal text-muted-foreground">
                        {formatGs(l.precio)} · {paresDe(l)} {paresDe(l) === 1 ? 'par' : 'pares'}
                      </span>
                    </th>
                    {columnas.map((t) => (
                      <td key={t} className="px-0.5 py-1.5 text-center">
                        {l.talles.includes(t) ? (
                          <Cantidad
                            compacto
                            talle={t}
                            nombre={`${nombre} talle ${t}`}
                            valor={cantidades[i][t] ?? ''}
                            onCambiar={(v) => setCantidades((c) => c.map((x, k) => (k === i ? { ...x, [t]: v } : x)))}
                          />
                        ) : (
                          <span className="text-muted-foreground/50">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  )
}
