import { Download, ListFilter, Package, Plus, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardBody } from '@/components/ui/card'
import { Cargando, ErrorBox, Vacio } from '@/components/ui/estado'
import { ConfirmModal, Modal } from '@/components/ui/modal'
import { MultiSelect } from '@/components/ui/multiselect'
import { AccionBuscador, Buscador, Th } from '@/components/ui/tabla'
import { useCatalogo } from '@/hooks/useCatalogo'
import { productos as recursoProductos } from '@/hooks/useDatos'
import { useEstadoSesion } from '@/hooks/useEstadoSesion'
import { agruparModelos, fotoDe } from '@/lib/catalogo'
import { cajasEnPedidos, eliminarProducto, importarProductos } from '@/lib/catalogoDatos'
import type { Producto } from '@/lib/database.types'
import { formatMiles, normalizar } from '@/lib/format'
import { opcionesDe, ordenar, type Orden } from '@/lib/orden'
import { conflictosDeStock, conservarStock, descargarPlantilla, leerExcel, resumenImportacion, type Lectura } from '@/lib/productosExcel'
import FormProducto from './FormProducto'
import ProductoDetalle from './ProductoDetalle'

const MAX_VISIBLES = 200

type CampoOrden = 'codigo' | 'descripcion' | 'marca' | 'proveedor' | 'color' | 'material' | 'precio'

const COLUMNAS: [CampoOrden, string][] = [
  ['codigo', 'Código'],
  ['descripcion', 'Descripción'],
  ['marca', 'Marca'],
  ['proveedor', 'Proveedor'],
  ['color', 'Color'],
  ['material', 'Material'],
  ['precio', 'Precio'],
]

interface Filtros {
  busqueda: string
  marcas: string[]
  proveedores: string[]
  orden: Orden<CampoOrden>
}

const FILTROS_INICIALES: Filtros = { busqueda: '', marcas: [], proveedores: [], orden: { campo: 'codigo', dir: 'asc' } }
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function Productos() {
  const { productos, fotos, loading, error } = useCatalogo()
  const [f, setF] = useEstadoSesion<Filtros>('productos.filtros', FILTROS_INICIALES)
  const cambiar = (p: Partial<Filtros>) => setF((s) => ({ ...s, ...p }))
  const [panel, setPanel] = useState(false)
  const [editando, setEditando] = useState<Producto[] | null>(null)
  const [borrando, setBorrando] = useState<Producto[] | null>(null)
  // Los ids del producto abierto: tras guardar o refrescar se vuelve a buscar.
  const [abierto, setAbierto] = useState<string[]>([])
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const [importando, setImportando] = useState(false)
  const [enPedidos, setEnPedidos] = useState<Map<string, number>>(new Map())
  const [mantener, setMantener] = useState(true)
  const archivo = useRef<HTMLInputElement>(null)

  if (loading && productos.length === 0) return <Cargando />
  if (error && productos.length === 0) return <ErrorBox mensaje={error} />

  const q = normalizar(f.busqueda)
  // Una fila por producto; se muestra si alguna de sus curvas coincide con la búsqueda.
  const coinciden = agruparModelos(productos).filter(
    ([p, ...resto]) =>
      (!f.marcas.length || f.marcas.includes(p.marca)) &&
      (!f.proveedores.length || f.proveedores.includes(p.proveedor)) &&
      (!q || [p, ...resto].some((c) => normalizar(`${c.codigo} ${c.descripcion} ${c.detalle} ${c.proveedor} ${c.color} ${c.material} ${c.curva}`).includes(q))),
  )
  const filtrados = ordenar(coinciden, f.orden, (g, campo) => g[0][campo])
  const nFiltros = f.marcas.length + f.proveedores.length
  const th = { orden: f.orden, onOrdenar: (orden: Orden<CampoOrden>) => cambiar({ orden }) }
  const detalle = agruparModelos(productos).find((g) => g.some((p) => abierto.includes(p.id)))
  const abrir = (g: Producto[]) => setAbierto(g.map((p) => p.id))
  const resumen = lectura && resumenImportacion(lectura.productos, productos)
  const conflictos = lectura ? conflictosDeStock(lectura.productos, productos, enPedidos) : []

  async function elegirArchivo(f: File | undefined) {
    if (!f) return
    const r = await leerExcel(f)
    if (archivo.current) archivo.current.value = ''
    if ('error' in r) return void toast.error(r.error)
    try {
      // Con el stock y los pedidos de ahora, para avisar sobre datos al día.
      const [pedidas] = await Promise.all([cajasEnPedidos(), recursoProductos.refetch()])
      setEnPedidos(pedidas)
      setMantener(true)
      setLectura(r)
    } catch (e) {
      toast.error(mensaje(e))
    }
  }

  async function importar() {
    if (!lectura) return
    setImportando(true)
    try {
      await importarProductos(mantener ? conservarStock(lectura.productos, conflictos) : lectura.productos)
      toast.success(`${lectura.productos.length} productos importados.`)
      setLectura(null)
    } catch (e) {
      toast.error(mensaje(e))
    } finally {
      setImportando(false)
    }
  }

  async function borrar() {
    if (!borrando) return
    try {
      await eliminarProducto(borrando.map((p) => p.id))
      setBorrando(null)
      setAbierto([])
    } catch (e) {
      toast.error(mensaje(e))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Buscador
          valor={f.busqueda}
          onCambiar={(busqueda) => cambiar({ busqueda })}
          placeholder="Código o descripción…"
          className="w-full sm:w-80"
          acciones={<AccionBuscador icono={ListFilter} titulo="Filtros" onClick={() => setPanel((a) => !a)} insignia={nFiltros} activo={panel} />}
        />
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => descargarPlantilla().catch((e) => toast.error(mensaje(e)))}>
            <Download /> Plantilla
          </Button>
          <Button variant="outline" onClick={() => archivo.current?.click()}><Upload /> Importar Excel</Button>
          <Button onClick={() => setEditando([])}><Plus /> Nuevo</Button>
          <input ref={archivo} type="file" accept=".xlsx" hidden onChange={(e) => elegirArchivo(e.target.files?.[0])} />
        </div>
      </div>

      {panel && (
        <Card>
          <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MultiSelect label="Marca" opciones={opcionesDe(productos, (p) => p.marca)} seleccion={f.marcas} onCambiar={(marcas) => cambiar({ marcas })} />
            <MultiSelect label="Proveedor" opciones={opcionesDe(productos, (p) => p.proveedor)} seleccion={f.proveedores} onCambiar={(proveedores) => cambiar({ proveedores })} />
            <div className="flex items-end">
              <Button variant="ghost" onClick={() => cambiar({ marcas: [], proveedores: [] })} disabled={nFiltros === 0}>
                Limpiar filtros
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      <Card className="overflow-x-auto">
        {filtrados.length === 0 ? (
          <Vacio icono={Package} titulo="No hay productos" descripcion="Cargá uno nuevo o importá un Excel con la plantilla." />
        ) : (
          <table className="w-full text-sm">
            <thead className="whitespace-nowrap">
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <Th>Foto</Th>
                {COLUMNAS.map(([campo, titulo]) => (
                  <Th key={campo} campo={campo} {...th} className={campo === 'precio' ? 'text-right' : undefined}>{titulo}</Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtrados.slice(0, MAX_VISIBLES).map((g) => {
                const p = g[0]
                return (
                  <tr
                    key={p.id}
                    tabIndex={0}
                    onClick={() => abrir(g)}
                    onKeyDown={(e) => e.key === 'Enter' && abrir(g)}
                    className="cursor-pointer border-b border-border last:border-0 hover:bg-accent/40"
                  >
                    <td className="px-3 py-1">
                      {fotoDe(fotos, p) ? (
                        <img src={fotoDe(fotos, p)} alt="" className="size-10 rounded border border-border bg-white object-contain" />
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="tabular whitespace-nowrap px-3 py-2 font-medium">{p.codigo}</td>
                    <td className="max-w-[18rem] truncate whitespace-nowrap px-3 py-2" title={p.descripcion}>{p.descripcion}</td>
                    {[p.marca, p.proveedor, p.color, p.material].map((v, i) => (
                      <td key={i} className="max-w-[10rem] truncate whitespace-nowrap px-3 py-2 text-muted-foreground" title={v}>{v}</td>
                    ))}
                    <td className="tabular whitespace-nowrap px-3 py-2 text-right">{formatMiles(p.precio)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {filtrados.length > MAX_VISIBLES && (
          <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
            Mostrando {MAX_VISIBLES} de {filtrados.length}. Usá la búsqueda para ver el resto.
          </p>
        )}
      </Card>

      {detalle && !editando && (
        <ProductoDetalle
          grupo={detalle}
          lista={filtrados}
          fotos={fotos}
          tapado={Boolean(borrando)}
          onCambiar={abrir}
          onCerrar={() => setAbierto([])}
          onEditar={() => setEditando(detalle)}
          onBorrar={() => setBorrando(detalle)}
        />
      )}

      {editando && (
        <FormProducto
          grupo={editando}
          todos={productos}
          fotos={fotos}
          onCerrar={() => setEditando(null)}
          onGuardado={() => setEditando(null)}
        />
      )}

      <Modal
        abierto={Boolean(lectura)}
        titulo="Importar productos"
        descripcion="Revisá el resumen antes de guardar."
        onCerrar={() => setLectura(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setLectura(null)}>Cancelar</Button>
            <Button onClick={importar} disabled={importando || !lectura?.productos.length}>
              {importando ? 'Importando…' : 'Importar'}
            </Button>
          </>
        }
      >
        {lectura && resumen && (
          <div className="space-y-2 text-sm">
            <p>
              <strong>{resumen.nuevos}</strong> nuevos · <strong>{resumen.actualizar}</strong> a actualizar ·{' '}
              <strong>{lectura.errores.length}</strong> filas con errores (no se importan)
            </p>
            {conflictos.length > 0 && (
              <div className="space-y-2 rounded-md border border-warning/50 bg-warning/8 p-3">
                <p className="font-medium">
                  {conflictos.length === 1 ? 'Una curva tiene pedidos' : `${conflictos.length} curvas tienen pedidos`} y el Excel trae otro stock.
                </p>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
                  {conflictos.map((c) => (
                    <li key={c.clave}>
                      <span className="font-medium">{c.nombre}</span>: en la app {c.enApp}, en el Excel {c.enExcel} · {c.enPedidos} en pedidos
                    </li>
                  ))}
                </ul>
                <fieldset className="space-y-1">
                  <legend className="sr-only">Qué stock queda</legend>
                  <label className="flex items-start gap-2">
                    <input type="radio" name="stock" className="mt-1" checked={mantener} onChange={() => setMantener(true)} />
                    Mantener las cajas de la app (el resto se actualiza)
                  </label>
                  <label className="flex items-start gap-2">
                    <input type="radio" name="stock" className="mt-1" checked={!mantener} onChange={() => setMantener(false)} />
                    Usar las cajas del Excel
                  </label>
                </fieldset>
              </div>
            )}
            {lectura.errores.length > 0 && (
              <ul className="max-h-52 overflow-y-auto text-xs text-destructive">
                {lectura.errores.map((e) => <li key={e.fila}>Fila {e.fila}: {e.motivo}</li>)}
              </ul>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        abierto={Boolean(borrando)}
        titulo="Eliminar producto"
        mensaje={<>Se elimina <strong>{borrando?.[0].codigo} {borrando?.[0].descripcion}</strong>{(borrando?.length ?? 0) > 1 ? ` con sus ${borrando?.length} curvas` : ''}. Los pedidos ya guardados no cambian.</>}
        onConfirmar={borrar}
        onCancelar={() => setBorrando(null)}
      />
    </div>
  )
}
