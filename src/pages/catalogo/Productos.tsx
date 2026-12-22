import { Download, Package, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Cargando, ErrorBox, Vacio } from '@/components/ui/estado'
import { Field, Input, Select } from '@/components/ui/field'
import { ConfirmModal, Modal } from '@/components/ui/modal'
import { useCatalogo } from '@/hooks/useCatalogo'
import { claveFoto } from '@/lib/catalogo'
import { copiarImagen, eliminarProducto, guardarImagen, guardarProducto, importarProductos } from '@/lib/catalogoDatos'
import type { Producto } from '@/lib/database.types'
import { formatMiles, normalizar, parseEntero } from '@/lib/format'
import { prepararFotoProducto } from '@/lib/imagen'
import { descargarPlantilla, leerExcel, resumenImportacion, type Lectura } from '@/lib/productosExcel'
import { escribirCurva, escribirTalles, leerCurva, leerTalles } from '@/lib/talles'
import EditorCaja from './EditorCaja'

const MAX_VISIBLES = 200
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

const VACIO = {
  codigo: '', descripcion: '', marca: '', color: '', material: '', curva: '', precio: '',
  tipo: 'libre', talles: '', composicion: '', paresCaja: '', cajas: '',
}

function FormProducto({
  producto,
  marcas,
  fotos,
  onCerrar,
  onGuardado,
}: {
  producto: Producto | null
  marcas: string[]
  fotos: Map<string, string>
  onCerrar: () => void
  onGuardado: () => void
}) {
  const [f, setF] = useState(
    producto
      ? {
          codigo: producto.codigo,
          descripcion: producto.descripcion,
          marca: producto.marca,
          color: producto.color,
          material: producto.material,
          curva: producto.curva,
          precio: formatMiles(producto.precio),
          tipo: producto.composicion ? 'cerrada' : 'libre',
          talles: escribirTalles(producto.talles),
          composicion: escribirCurva(producto.composicion ?? []),
          paresCaja: String(producto.pares_caja ?? ''),
          cajas: String(producto.cajas ?? ''),
        }
      : VACIO,
  )
  const [guardando, setGuardando] = useState(false)
  const talles = leerTalles(f.talles)
  const cerrada = f.tipo === 'cerrada'
  const composicion = leerCurva(f.composicion)
  const totalCurva = composicion?.reduce((s, c) => s + c.cantidad, 0) ?? 0
  // undefined: no se toco la foto · null: se quito · Blob: foto nueva
  const [fotoNueva, setFotoNueva] = useState<Blob | null | undefined>(undefined)
  const [previa, setPrevia] = useState<string | null>(null)
  const fotoActual = fotos.get(claveFoto(f))
  const fotoAnterior = producto ? fotos.get(claveFoto(producto)) : undefined
  // Si al editar se cambia codigo, color o marca, la foto acompaña al producto.
  const foto = fotoNueva !== undefined ? previa : (fotoActual ?? fotoAnterior ?? null)

  useEffect(() => {
    if (!fotoNueva) return setPrevia(null)
    const url = URL.createObjectURL(fotoNueva)
    setPrevia(url)
    return () => URL.revokeObjectURL(url)
  }, [fotoNueva])

  async function elegirFoto(archivo: File | undefined) {
    if (!archivo) return
    try {
      setFotoNueva(await prepararFotoProducto(archivo))
    } catch (err) {
      toast.error(mensaje(err))
    }
  }

  const campo = (nombre: keyof typeof VACIO) => ({
    value: f[nombre],
    onChange: (e: { target: { value: string } }) => setF({ ...f, [nombre]: e.target.value }),
  })

  async function guardar(e: FormEvent) {
    e.preventDefault()
    const precio = parseEntero(f.precio)
    if (!f.codigo.trim() || !f.descripcion.trim() || !f.marca.trim()) return toast.error('Completá código, descripción y marca.')
    if (!cerrada && !talles.length) return toast.error('Indicá al menos un talle.')
    if (cerrada && !composicion?.length) return toast.error('Agregá al menos un talle a la caja.')
    if (cerrada && f.cajas === '') return toast.error('Indicá las cajas disponibles.')
    if (precio === null) return toast.error('Indicá el precio.')
    setGuardando(true)
    try {
      await guardarProducto(
        {
          codigo: f.codigo.trim(),
          descripcion: f.descripcion.trim(),
          marca: f.marca.trim(),
          color: f.color.trim(),
          material: f.material.trim(),
          curva: f.curva.trim(),
          talles: cerrada ? composicion!.map((c) => c.talle) : talles,
          precio,
          composicion: cerrada ? composicion : null,
          pares_caja: cerrada ? totalCurva : parseEntero(f.paresCaja) || null,
          cajas: cerrada ? parseEntero(f.cajas) : null,
        },
        producto?.id,
      )
      if (fotoNueva !== undefined) await guardarImagen(f, fotoNueva)
      else if (!fotoActual && fotoAnterior && producto) await copiarImagen(producto, f)
      toast.success('Producto guardado.')
      onGuardado()
    } catch (err) {
      toast.error(mensaje(err))
      setGuardando(false)
    }
  }

  return (
    <Modal abierto titulo={producto ? 'Editar producto' : 'Nuevo producto'} onCerrar={onCerrar} ancho="max-w-4xl">
      <form onSubmit={guardar} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Código"><Input autoFocus {...campo('codigo')} /></Field>
        <Field label="Marca">
          <Input list="marcas" {...campo('marca')} />
          <datalist id="marcas">{marcas.map((m) => <option key={m} value={m} />)}</datalist>
        </Field>
        <Field label="Descripción" className="sm:col-span-2"><Input {...campo('descripcion')} /></Field>
        <Field label="Color"><Input {...campo('color')} /></Field>
        <Field label="Material"><Input {...campo('material')} /></Field>
        <Field label="Precio por par (Gs.)"><Input inputMode="numeric" {...campo('precio')} /></Field>
        <Field label="Curva" hint="Nombre, solo si hay más de una."><Input {...campo('curva')} /></Field>
        <Field label="Tipo de curva" className="sm:col-span-2">
          <Select {...campo('tipo')}>
            <option value="libre">Libre: la arma el cliente</option>
            <option value="cerrada">Cerrada: caja armada, con stock</option>
          </Select>
        </Field>
        {cerrada ? (
          <>
            <Field label="Cajas disponibles" className="sm:col-span-2"><Input inputMode="numeric" {...campo('cajas')} /></Field>
            <Field label="Composición de la caja" className="min-w-0 sm:col-span-2 lg:col-span-4">
              <EditorCaja valor={f.composicion} onCambiar={(composicion) => setF((a) => ({ ...a, composicion }))} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Talles" hint={talles.length ? talles.join(' · ') : 'Ej.: 34-40 o P, M, G, GG'}>
              <Input {...campo('talles')} />
            </Field>
            <Field label="Pares por caja" hint="Vacío: pares sueltos, sin límite."><Input inputMode="numeric" {...campo('paresCaja')} /></Field>
          </>
        )}
        <Field label="Foto" className="sm:col-span-2 lg:col-span-4" hint="La comparten los materiales del mismo código y color.">
          <div className="flex flex-wrap items-center gap-3">
            {foto && <img src={foto} alt="Foto del producto" className="size-20 rounded-md border border-border bg-white object-contain" />}
            <input
              type="file"
              accept="image/*"
              aria-label="Foto"
              className="max-w-full text-xs"
              onChange={(e) => elegirFoto(e.target.files?.[0])}
            />
            {foto && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setFotoNueva(null)}>Quitar foto</Button>
            )}
          </div>
        </Field>
        <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="button" variant="outline" onClick={onCerrar}>Cancelar</Button>
          <Button type="submit" disabled={guardando}>Guardar</Button>
        </div>
      </form>
    </Modal>
  )
}

export default function Productos() {
  const { productos, fotos, loading, error } = useCatalogo()
  const [marca, setMarca] = useState('')
  const [buscar, setBuscar] = useState('')
  const [editando, setEditando] = useState<Producto | 'nuevo' | null>(null)
  const [borrando, setBorrando] = useState<Producto | null>(null)
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const [importando, setImportando] = useState(false)
  const archivo = useRef<HTMLInputElement>(null)

  if (loading && productos.length === 0) return <Cargando />
  if (error && productos.length === 0) return <ErrorBox mensaje={error} />

  const marcas = [...new Set(productos.map((p) => p.marca))]
  const q = normalizar(buscar)
  const filtrados = productos.filter(
    (p) =>
      (!marca || p.marca === marca) &&
      (!q || normalizar(`${p.codigo} ${p.descripcion} ${p.color} ${p.material} ${p.curva}`).includes(q)),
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
      await eliminarProducto(borrando.id)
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
          <Button onClick={() => setEditando('nuevo')}><Plus /> Nuevo</Button>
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
              {filtrados.slice(0, MAX_VISIBLES).map((p) => (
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
                  <td className="px-3 py-2">{p.curva}</td>
                  <td className="tabular px-3 py-2">
                    {p.composicion ? escribirCurva(p.composicion) : escribirTalles(p.talles)}
                    {!p.composicion && p.pares_caja ? ` (caja de ${p.pares_caja})` : ''}
                  </td>
                  <td className="tabular px-3 py-2">{p.cajas ?? '—'}</td>
                  <td className="tabular px-3 py-2 text-right">{formatMiles(p.precio)}</td>
                  <td className="whitespace-nowrap px-2 text-right">
                    <Button variant="ghost" size="icon" aria-label={`Editar ${p.codigo}`} onClick={() => setEditando(p)}><Pencil /></Button>
                    <Button variant="ghost" size="icon" aria-label={`Eliminar ${p.codigo}`} onClick={() => setBorrando(p)}><Trash2 /></Button>
                  </td>
                </tr>
              ))}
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
          producto={editando === 'nuevo' ? null : editando}
          marcas={marcas}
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
        mensaje={<>Se elimina <strong>{borrando?.codigo} {borrando?.descripcion}</strong>. Los pedidos ya guardados no cambian.</>}
        onConfirmar={borrar}
        onCancelar={() => setBorrando(null)}
      />
    </div>
  )
}
