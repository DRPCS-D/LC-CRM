import { ArrowLeft, ImageOff, Pencil, Search, ShoppingCart, Tag } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Cargando, ErrorBox, Vacio } from '@/components/ui/estado'
import { Input } from '@/components/ui/field'
import { useCatalogo } from '@/hooks/useCatalogo'
import { cambiarCarrito, lineasDeTarjeta, paresDe, useCarrito, vaciarCarrito, type Carrito } from '@/lib/carrito'
import { agruparTarjetas, claveModelo, fotoDe, type Tarjeta } from '@/lib/catalogo'
import { formatMiles, normalizar } from '@/lib/format'
import AvisoEdicion from './AvisoEdicion'
import DetalleTarjeta from './DetalleTarjeta'
import PopupTalles from './PopupTalles'

/** Tarjeta de marca: un collage con las fotos de sus productos. */
function TarjetaMarca({
  marca,
  fotos,
  cantidad,
  coinciden,
  onElegir,
}: {
  marca: string
  fotos: string[]
  cantidad: number
  /** Productos que coinciden con la busqueda (null si no se busca nada). */
  coinciden: number | null
  onElegir: () => void
}) {
  return (
    <button type="button" onClick={onElegir} aria-label={`Elegir marca ${marca}`} className="text-left">
      <Card className="overflow-hidden transition-shadow hover:shadow-md">
        <div className="grid aspect-square grid-cols-2 grid-rows-2 gap-px bg-border">
          {[0, 1, 2, 3].map((i) =>
            fotos[i] ? (
              <img key={i} src={fotos[i]} alt="" className="size-full bg-white object-contain" />
            ) : (
              <div key={i} className="flex items-center justify-center bg-white">
                {i === 0 && <Tag className="size-6 text-neutral-300" />}
              </div>
            ),
          )}
        </div>
        <div className="border-t border-border p-3">
          <p className="text-sm font-semibold">{marca}</p>
          <p className="text-xs text-muted-foreground">
            {coinciden === null
              ? `${cantidad} ${cantidad === 1 ? 'producto' : 'productos'}`
              : `${coinciden} de ${cantidad} coinciden`}
          </p>
        </div>
      </Card>
    </button>
  )
}

function TarjetaProducto({
  tarjeta,
  foto,
  carrito,
  onAbrir,
  onVer,
}: {
  tarjeta: Tarjeta
  foto: string | undefined
  carrito: Carrito
  /** Cargar cantidades. */
  onAbrir: () => void
  /** Ver toda la información. */
  onVer: () => void
}) {
  const enCarrito = lineasDeTarjeta(carrito, tarjeta)
  const pares = enCarrito.reduce((s, l) => s + paresDe(l), 0)

  return (
    <Card className="relative flex cursor-pointer flex-col overflow-hidden transition-shadow hover:shadow-md">
      {/* Cubre toda la tarjeta; el botón del carrito queda por encima. */}
      <button type="button" className="absolute inset-0 z-10" aria-label={`Ver ${tarjeta.codigo} ${tarjeta.color} ${tarjeta.material}`} onClick={onVer} />
      <div className="relative flex aspect-square items-center justify-center bg-white">
        {foto ? (
          <img src={foto} alt={`${tarjeta.descripcion} ${tarjeta.color} ${tarjeta.material}`} className="size-full object-contain" />
        ) : (
          <ImageOff className="size-8 text-neutral-300" aria-label="Sin foto" />
        )}
        {pares > 0 && (
          <span className="tabular absolute right-2 top-2 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
            {pares} pares
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 border-t border-border p-3">
        <div>
          <p className="tabular text-xs text-muted-foreground">{tarjeta.codigo}</p>
          <p className="text-sm font-medium leading-snug">{tarjeta.descripcion}</p>
          <p className="text-xs font-medium text-primary">{[tarjeta.color || 'Color único', tarjeta.material].filter(Boolean).join(' · ')}</p>
        </div>
        <ul className="tabular mt-auto space-y-0.5 text-xs">
          {tarjeta.variantes.map((v) => (
            <li key={v.id} className="flex justify-between gap-2">
              <span className="text-muted-foreground">
                {v.curva ? `Curva ${v.curva}` : 'Precio por par'}
                {v.composicion && (v.cajas ? ` · ${v.cajas} ${v.cajas === 1 ? 'caja' : 'cajas'}` : ' · sin stock')}
              </span>
              <span className="font-semibold">{formatMiles(v.precio)}</span>
            </li>
          ))}
        </ul>
        <Button
          size="sm"
          className="relative z-20"
          variant={pares > 0 ? 'outline' : 'primary'}
          aria-label={`${pares > 0 ? 'Editar' : 'Agregar al carrito'} ${tarjeta.codigo} ${tarjeta.color} ${tarjeta.material}`}
          onClick={onAbrir}
        >
          {pares > 0 ? <><Pencil /> Editar cantidades</> : <><ShoppingCart /> Agregar al carrito</>}
        </Button>
      </div>
    </Card>
  )
}

export default function Vitrina() {
  const carrito = useCarrito()
  const { productos, fotos, loading, error } = useCatalogo()
  const datos = { productos, fotos }
  const [buscar, setBuscar] = useState('')
  const [abierta, setAbierta] = useState<Tarjeta | null>(null)
  const [viendo, setViendo] = useState<Tarjeta | null>(null)

  if (loading && productos.length === 0) return <Cargando />
  if (error && productos.length === 0) return <ErrorBox mensaje={error} />

  const marcas = [...new Set([...datos.productos.map((p) => p.marca), ...(carrito.marca ? [carrito.marca] : [])])].sort()
  const bloqueada = carrito.lineas.length > 0 || carrito.notaId !== null
  const q = normalizar(buscar)
  const coincide = (t: Tarjeta) =>
    !q || normalizar(`${t.codigo} ${t.descripcion} ${t.color} ${t.material} ${t.variantes[0].detalle}`).includes(q)
  const tarjetas = agruparTarjetas(datos.productos, carrito.marca).filter(coincide)

  const buscador = (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="w-64 pl-9"
        aria-label="Buscar por código"
        placeholder="Buscar por código o descripción…"
        value={buscar}
        onChange={(e) => setBuscar(e.target.value)}
      />
    </div>
  )

  // Paso 1: elegir la marca. Con una busqueda, solo las marcas que tienen coincidencias.
  if (!carrito.marca) {
    const tarjetasMarca = marcas
      .map((m) => ({ marca: m, todas: agruparTarjetas(datos.productos, m) }))
      .map((m) => ({ ...m, coinciden: m.todas.filter(coincide) }))
      .filter((m) => m.coinciden.length > 0)

    return (
      <div className="space-y-4">
        <AvisoEdicion />
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-lg font-semibold">Elegí la marca</h1>
          {buscador}
        </div>
        {tarjetasMarca.length === 0 ? (
          <Vacio icono={Tag} titulo={q ? 'Ningún producto coincide con la búsqueda' : 'No hay productos cargados'} />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {tarjetasMarca.map(({ marca, todas, coinciden }) => (
              <TarjetaMarca
                key={marca}
                marca={marca}
                fotos={todas.map((t) => fotoDe(datos.fotos, t)).filter((x): x is string => Boolean(x)).slice(0, 4)}
                cantidad={todas.length}
                coinciden={q ? coinciden.length : null}
                onElegir={() => cambiarCarrito((c) => ({ ...c, marca }))}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <AvisoEdicion />
      <div className="flex flex-wrap items-center gap-3">
        {!bloqueada && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setBuscar('')
              cambiarCarrito((c) => ({ ...c, marca: '' }))
            }}
          >
            <ArrowLeft /> Marcas
          </Button>
        )}
        <h1 className="text-lg font-semibold">{carrito.marca}</h1>
        {buscador}
        {carrito.lineas.length > 0 && (
          <>
            <button
              type="button"
              className="text-xs text-muted-foreground underline"
              onClick={() => confirm('Se vacía el carrito y los datos del pedido en armado. ¿Seguir?') && vaciarCarrito()}
            >
              Vaciar para cambiar de marca
            </button>
            <Link to="/catalogo/carrito" className="ml-auto">
              <Button><ShoppingCart /> Ver carrito ({carrito.lineas.length})</Button>
            </Link>
          </>
        )}
      </div>

      {tarjetas.length === 0 ? (
        <Vacio titulo={q ? 'Ningún producto coincide con la búsqueda' : 'No hay productos para mostrar'} />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {tarjetas.map((t) => (
            <TarjetaProducto
              key={claveModelo(t)}
              tarjeta={t}
              foto={fotoDe(datos.fotos, t)}
              carrito={carrito}
              onAbrir={() => setAbierta(t)}
              onVer={() => setViendo(t)}
            />
          ))}
        </div>
      )}

      {viendo && (
        <DetalleTarjeta
          key={claveModelo(viendo)}
          tarjeta={viendo}
          foto={fotoDe(datos.fotos, viendo)}
          enCarrito={lineasDeTarjeta(carrito, viendo).reduce((s, l) => s + paresDe(l), 0)}
          onCerrar={() => setViendo(null)}
          onAgregar={() => {
            setAbierta(viendo)
            setViendo(null)
          }}
        />
      )}

      {abierta && (
        <PopupTalles
          // Con la clave, abrir otra tarjeta parte con sus propias cantidades.
          key={claveModelo(abierta)}
          tarjeta={abierta}
          foto={fotoDe(datos.fotos, abierta)}
          existentes={lineasDeTarjeta(carrito, abierta)}
          onCerrar={() => setAbierta(null)}
        />
      )}
    </div>
  )
}
