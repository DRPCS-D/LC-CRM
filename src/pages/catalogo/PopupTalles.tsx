import { ImageOff } from 'lucide-react'
import { useState } from 'react'
import Cantidad from '@/components/Cantidad'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import {
  cambiarCarrito,
  cajasDe,
  conTarjeta,
  lineaDeProducto,
  paresDe,
  paresPorCaja,
  problemaDeLinea,
  usaCajas,
  type Linea,
} from '@/lib/carrito'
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
  const [escrito, setEscrito] = useState(() => bases.map((b) => ({ cantidades: { ...b.cantidades }, cajas: b.cajas ?? '' })))

  const lineas = bases.map((b, i): Linea => ({ ...b, ...escrito[i] }))
  const conCajas = lineas.some(usaCajas)
  // Una fila a medias (caja incompleta, sin stock) no se puede agregar.
  const aMedias = lineas.some((l) => (l.tipo === 'cerrada' ? cajasDe(l) > 0 : paresPorCaja(l) > 0) && problemaDeLinea(l))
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
      descripcion={`${tarjeta.color || 'Único color'} · ${conCajas ? 'elegí las cajas.' : 'cargá las cantidades por material y talle.'}`}
      onCerrar={onCerrar}
      ancho="max-w-5xl"
      footer={
        // Celular: el total arriba, a todo el ancho; los dos botones debajo.
        <div className="flex w-full flex-wrap items-center gap-2 sm:flex-nowrap">
          <p className="tabular order-first w-full text-center text-sm text-muted-foreground sm:order-none sm:w-auto sm:flex-1 sm:text-right">
            Total: <strong className="text-foreground">{pares} {pares === 1 ? 'par' : 'pares'}</strong> · <strong className="text-foreground">{formatGs(total)}</strong>
          </p>
          <Button variant="outline" onClick={onCerrar} className="flex-1 sm:order-first sm:flex-none">Volver al catálogo</Button>
          <Button onClick={confirmar} disabled={Boolean(aMedias) || (!enCarrito && pares === 0)} className="flex-1 sm:flex-none">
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
                {conCajas && <th scope="col" className="px-2 py-2 text-center text-xs font-medium">Cajas</th>}
                {columnas.map((t) => (
                  <th key={t} scope="col" className="px-1 py-2 text-center text-xs font-medium">{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lineas.map((l, i) => {
                const nombre = [tarjeta.codigo, tarjeta.color, l.material, l.curva].filter(Boolean).join(' ')
                const porCaja = paresPorCaja(l)
                const titulo = [l.material, l.curva && `Curva ${l.curva}`].filter(Boolean).join(' · ') || 'Único'
                const editar = (cambio: Partial<(typeof escrito)[number]>) =>
                  setEscrito((c) => c.map((x, k) => (k === i ? { ...x, ...cambio } : x)))
                return (
                  <tr key={l.clave} className="border-t border-border" aria-label={titulo}>
                    <th scope="row" className="sticky left-0 z-10 bg-card py-1.5 pr-3 text-left font-semibold">
                      {titulo}
                      <span className="tabular block text-[11px] font-normal text-muted-foreground">
                        {formatGs(l.precio)} · {paresDe(l)} {paresDe(l) === 1 ? 'par' : 'pares'}
                      </span>
                      {l.tipo === 'cerrada' && (
                        <span className="tabular block text-[11px] font-normal text-muted-foreground">
                          {porCaja} por caja · {l.disponibles ? `${l.disponibles} disponibles` : 'sin stock'}
                        </span>
                      )}
                      {l.tipo === 'caja' && (
                        <span className={`tabular block text-[11px] font-normal ${porCaja > 0 && porCaja !== l.paresCaja ? 'text-destructive' : 'text-muted-foreground'}`}>
                          Armá la caja: {porCaja} de {l.paresCaja}
                        </span>
                      )}
                    </th>
                    {conCajas && (
                      <td className="px-2 py-1.5 text-center">
                        {usaCajas(l) ? (
                          <Cantidad
                            compacto
                            talle="Cajas"
                            nombre={`${nombre} cajas`}
                            valor={l.cajas ?? ''}
                            maximo={l.disponibles ?? undefined}
                            onCambiar={(v) => editar({ cajas: v })}
                          />
                        ) : (
                          <span className="text-muted-foreground/50">—</span>
                        )}
                      </td>
                    )}
                    {columnas.map((t) => (
                      <td key={t} className="px-0.5 py-1.5 text-center">
                        {!l.talles.includes(t) ? (
                          <span className="text-muted-foreground/50">—</span>
                        ) : l.tipo === 'cerrada' ? (
                          <span className="tabular font-medium">{l.cantidades[t] ?? '—'}</span>
                        ) : (
                          <Cantidad
                            compacto
                            talle={t}
                            nombre={`${nombre} talle ${t}`}
                            valor={l.cantidades[t] ?? ''}
                            onCambiar={(v) => editar({ cantidades: { ...l.cantidades, [t]: v } })}
                          />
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
