import { ImageOff, Pencil, ShoppingCart, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardBody } from '@/components/ui/card'
import { Cargando, ErrorBox, Vacio } from '@/components/ui/estado'
import { useCatalogo } from '@/hooks/useCatalogo'
import { cajasDe, cambiarCarrito, paresDe, problemaDeLinea, sinLinea, totales, usaCajas, useCarrito } from '@/lib/carrito'
import { agruparTarjetas, claveFoto, nombreVariante, type Tarjeta } from '@/lib/catalogo'
import { formatGs } from '@/lib/format'
import AvisoEdicion from './AvisoEdicion'
import PopupTalles from './PopupTalles'

/** Revision del pedido: las cantidades se cargan en el catalogo y se retocan con "Editar". */
export default function VerCarrito() {
  const carrito = useCarrito()
  const navegar = useNavigate()
  const { productos, fotos, loading, error } = useCatalogo()
  const datos = { productos, fotos }
  const [abierta, setAbierta] = useState<Tarjeta | null>(null)

  if (loading && productos.length === 0) return <Cargando />
  if (error && productos.length === 0) return <ErrorBox mensaje={error} />

  if (!carrito.lineas.length) {
    return (
      <div className="space-y-4">
        <AvisoEdicion />
        <Vacio
          icono={ShoppingCart}
          titulo="El carrito está vacío"
          accion={<Link to="/catalogo"><Button>Ir al catálogo</Button></Link>}
        />
      </div>
    )
  }

  const { pares, subtotal } = totales(carrito)
  const tarjetas = agruparTarjetas(datos.productos, carrito.marca)

  function seguir() {
    const mal = carrito.lineas.find((l) => problemaDeLinea(l))
    if (mal) return toast.error(`${mal.codigo} ${nombreVariante(mal)}: ${problemaDeLinea(mal)}. Editalo o quitalo.`)
    navegar('/catalogo/finalizar')
  }

  return (
    <div className="space-y-4">
      <AvisoEdicion />
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Carrito · {carrito.marca}</h1>
        <Link to="/catalogo" className="text-sm text-muted-foreground hover:text-foreground">Seguir agregando</Link>
      </div>

      <Card className="divide-y divide-border">
        {carrito.lineas.map((l) => {
          const talles = l.talles.filter((t) => Number(l.cantidades[t]) > 0)
          const nombre = `${l.codigo} ${nombreVariante(l)}`
          // Si el producto ya no existe en el catalogo no hay popup que abrir: solo se puede quitar.
          const tarjeta = tarjetas.find(
            (t) => t.codigo.toLowerCase() === l.codigo.toLowerCase() && t.color.toLowerCase() === l.color.toLowerCase(),
          )
          const foto = datos.fotos.get(claveFoto({ marca: carrito.marca, codigo: l.codigo, color: l.color }))
          return (
            <div key={l.clave} data-linea={nombre} className="flex flex-wrap items-center gap-3 p-4">
              <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-white">
                {foto ? <img src={foto} alt="" className="size-full object-contain" /> : <ImageOff className="size-4 text-neutral-300" />}
              </div>
              <div className="mr-auto min-w-0 text-sm">
                <p className="font-medium">
                  <span className="tabular">{l.codigo}</span> {l.descripcion}
                </p>
                <p className="text-xs text-muted-foreground">{nombreVariante(l)}</p>
                <p className="tabular mt-1 text-xs">
                  {talles.length ? talles.map((t) => `${t}/${l.cantidades[t]}`).join('  ') : <em>Sin cantidades</em>}
                  {usaCajas(l) && <strong> · {cajasDe(l)} {cajasDe(l) === 1 ? 'caja' : 'cajas'}</strong>}
                </p>
              </div>
              <div className="tabular text-right text-sm">
                <p className="font-semibold">{formatGs(paresDe(l) * l.precio)}</p>
                <p className="text-xs text-muted-foreground">{paresDe(l)} pares × {formatGs(l.precio)}</p>
              </div>
              <div className="flex">
                {tarjeta && (
                  <Button variant="ghost" size="sm" aria-label={`Editar ${nombre}`} onClick={() => setAbierta(tarjeta)}>
                    <Pencil /> Editar
                  </Button>
                )}
                <Button variant="ghost" size="sm" aria-label={`Quitar ${nombre}`} onClick={() => cambiarCarrito((c) => sinLinea(c, l.clave))}>
                  <Trash2 /> Quitar
                </Button>
              </div>
            </div>
          )
        })}
      </Card>

      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <p className="tabular mr-auto text-sm">
            <strong>{pares}</strong> pares · Subtotal <strong>{formatGs(subtotal)}</strong>
          </p>
          <Button onClick={seguir}>Finalizar pedido</Button>
        </CardBody>
      </Card>

      {abierta && (
        <PopupTalles
          key={claveFoto(abierta)}
          tarjeta={abierta}
          foto={datos.fotos.get(claveFoto(abierta))}
          existentes={carrito.lineas.filter(
            (l) => l.codigo.toLowerCase() === abierta.codigo.toLowerCase() && l.color.toLowerCase() === abierta.color.toLowerCase(),
          )}
          onCerrar={() => setAbierta(null)}
        />
      )}
    </div>
  )
}
