import { Download, Package, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Cargando, ErrorBox, Vacio } from '@/components/ui/estado'
import { Input, Select } from '@/components/ui/field'
import { ConfirmModal, Modal } from '@/components/ui/modal'
import { useCatalogo } from '@/hooks/useCatalogo'
import { agruparModelos, claveFoto } from '@/lib/catalogo'
import { eliminarProducto, importarProductos } from '@/lib/catalogoDatos'
import type { Producto } from '@/lib/database.types'
import { formatMiles, normalizar } from '@/lib/format'
import { descargarPlantilla, leerExcel, resumenImportacion, type Lectura } from '@/lib/productosExcel'
import { escribirCurva, escribirTalles } from '@/lib/talles'
import FormProducto from './FormProducto'

const MAX_VISIBLES = 200
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function Productos() {
  const { productos, fotos, loading, error } = useCatalogo()
  const [marca, setMarca] = useState('')
  const [buscar, setBuscar] = useState('')
  const [editando, setEditando] = useState<Producto[] | null>(null)
  const [borrando, setBorrando] = useState<Producto[] | null>(null)
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const [importando, setImportando] = useState(false)
  const archivo = useRef<HTMLInputElement>(null)

  if (loading && productos.length === 0) return <Cargando />
  if (error && productos.length === 0) return <ErrorBox mensaje={error} />

  const marcas = [...new Set(productos.map((p) => p.marca))]
  const q = normalizar(buscar)
  // Una fila por producto; se muestra si alguna de sus curvas coincide.
  const filtrados = agruparModelos(productos).filter((g) =>
    g.some(
      (p) =>
        (!marca || p.marca === marca) &&
        (!q || normalizar(`${p.codigo} ${p.descripcion} ${p.color} ${p.material} ${p.curva}`).includes(q)),
    ),
  )
  const resumen = lectura && resumenImportacion(lectura.productos, productos)

  async function elegirArchivo(f: File | undefined) {
    if (!f) return
    const r = await leerExcel(f)
    if (archivo.current) archivo.current.value = ''
    if ('error' in r) toast.error(r.error)
    else setLectura(r)
  }

  async function importar() {
    if (!lectura) return
    setImportando(true)
    try {
      await importarProductos(lectura.productos)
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
    } catch (e) {
      toast.error(mensaje(e))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-auto" value={marca} onChange={(e) => setMarca(e.target.value)} aria-label="Marca">
          <option value="">Todas las marcas</option>
          {marcas.map((m) => <option key={m}>{m}</option>)}
        </Select>
        <Input className="w-56" placeholder="Buscar código o descripción…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => descargarPlantilla().catch((e) => toast.error(mensaje(e)))}>
            <Download /> Plantilla
          </Button>
          <Button variant="outline" onClick={() => archivo.current?.click()}><Upload /> Importar Excel</Button>
          <Button onClick={() => setEditando([])}><Plus /> Nuevo</Button>
          <input ref={archivo} type="file" accept=".xlsx" hidden onChange={(e) => elegirArchivo(e.target.files?.[0])} />
        </div>
      </div>

      <Card className="overflow-x-auto">
        {filtrados.length === 0 ? (
          <Vacio icono={Package} titulo="No hay productos" descripcion="Cargá uno nuevo o importá un Excel con la plantilla." />
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                {['Foto', 'Código', 'Descripción','Marca', 'Color', 'Material', 'Curva', 'Talles', 'Cajas'].map((t) => (
                  <th key={t} className="px-3 py-2 font-medium">{t}</th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Precio</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtrados.slice(0, MAX_VISIBLES).map((g) => {
                const p = g[0]
                return (
                  <tr key={p.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-1">
                      {fotos.has(claveFoto(p)) ? (
                        <img src={fotos.get(claveFoto(p))} alt="" className="size-10 rounded border border-border bg-white object-contain" />
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="tabular px-3 py-2">{p.codigo}</td>
                    <td className="px-3 py-2">{p.descripcion}</td>
                    <td className="px-3 py-2">{p.marca}</td>
                    <td className="px-3 py-2">{p.color}</td>
                    <td className="px-3 py-2">{p.material}</td>
                    <td className="px-3 py-2">{g.map((c) => <div key={c.id}>{c.curva}</div>)}</td>
                    <td className="tabular px-3 py-2">
                      {g.map((c) => (
                        <div key={c.id}>
                          {c.composicion ? escribirCurva(c.composicion) : escribirTalles(c.talles)}
                          {!c.composicion && c.pares_caja ? ` (caja de ${c.pares_caja})` : ''}
                        </div>
                      ))}
                    </td>
                    <td className="tabular px-3 py-2">{g.map((c) => <div key={c.id}>{c.cajas ?? '—'}</div>)}</td>
                    <td className="tabular px-3 py-2 text-right">{formatMiles(p.precio)}</td>
                    <td className="whitespace-nowrap px-2 text-right">
                      <Button variant="ghost" size="icon" aria-label={`Editar ${p.codigo}`} onClick={() => setEditando(g)}><Pencil /></Button>
                      <Button variant="ghost" size="icon" aria-label={`Eliminar ${p.codigo}`} onClick={() => setBorrando(g)}><Trash2 /></Button>
                    </td>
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
