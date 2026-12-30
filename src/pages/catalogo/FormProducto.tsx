import { ImageOff, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Field, Input, Select, Textarea } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { VisorImagen } from '@/components/VisorImagen'
import { claveModelo, fotoDe } from '@/lib/catalogo'
import { copiarImagen, guardarCurvas, guardarImagen, type FilaCurva } from '@/lib/catalogoDatos'
import type { Producto } from '@/lib/database.types'
import { formatMiles, parseEntero } from '@/lib/format'
import { prepararFotoProducto } from '@/lib/imagen'
import { escribirCurva, escribirTalles, leerCurva, leerTalles } from '@/lib/talles'
import EditorCaja from './EditorCaja'

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Una curva tal como se escribe en la ventana. */
interface Curva {
  /** Solo para React: sigue identificando la tarjeta aunque se quiten otras. */
  clave: string
  id?: string
  nombre: string
  tipo: 'libre' | 'cerrada'
  talles: string
  composicion: string
  paresCaja: string
  cajas: string
  cajasAntes: number | null
}

const curvaNueva = (nombre: string): Curva => ({
  clave: crypto.randomUUID(), nombre, tipo: 'cerrada', talles: '', composicion: '', paresCaja: '', cajas: '', cajasAntes: null,
})

const curvaDe = (p: Producto): Curva => ({
  clave: p.id,
  id: p.id,
  nombre: p.curva,
  tipo: p.composicion ? 'cerrada' : 'libre',
  talles: escribirTalles(p.talles),
  composicion: escribirCurva(p.composicion ?? []),
  paresCaja: String(p.pares_caja ?? ''),
  cajas: String(p.cajas ?? ''),
  cajasAntes: p.cajas,
})

/** 'A', 'B', 'C'… la primera letra que no este usada. */
const letraLibre = (usadas: string[]) =>
  [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((l) => !usadas.some((u) => u.trim().toUpperCase() === l)) ?? ''

/**
 * Alta y edicion de un producto (modelo, color y material) con todas sus curvas.
 * Los datos de arriba, el precio incluido, valen para todas.
 */
export default function FormProducto({
  grupo,
  todos,
  fotos,
  onCerrar,
  onGuardado,
}: {
  /** Las curvas del producto (vacio si es nuevo). */
  grupo: Producto[]
  /** Todo el catalogo: marcas sugeridas y aviso de producto repetido. */
  todos: Producto[]
  fotos: Map<string, string>
  onCerrar: () => void
  onGuardado: () => void
}) {
  const base = grupo[0]
  const [f, setF] = useState({
    codigo: base?.codigo ?? '',
    marca: base?.marca ?? '',
    proveedor: base?.proveedor ?? '',
    detalle: base?.detalle ?? '',
    descripcion: base?.descripcion ?? '',
    color: base?.color ?? '',
    material: base?.material ?? '',
    precio: base ? formatMiles(base.precio) : '',
  })
  const [curvas, setCurvas] = useState<Curva[]>(() =>
    grupo.length ? grupo.map(curvaDe) : [{ ...curvaNueva(''), tipo: 'libre' }],
  )
  const [guardando, setGuardando] = useState(false)
  // undefined: no se toco la foto · null: se quito · Blob: foto nueva
  const [fotoNueva, setFotoNueva] = useState<Blob | null | undefined>(undefined)
  const [previa, setPrevia] = useState<string | null>(null)
  const [visor, setVisor] = useState(false)
  const fotoActual = fotos.get(claveModelo(f))
  const fotoAnterior = base ? fotos.get(claveModelo(base)) : undefined
  // Si al editar se cambia codigo, color, material o marca, la foto acompaña al producto.
  const propia = fotoNueva !== undefined ? previa : (fotoActual ?? fotoAnterior ?? null)
  // Sin foto propia, el catalogo muestra la de otro material del mismo color.
  const prestada = !propia && f.codigo ? fotoDe(fotos, f) : undefined
  const foto = propia ?? prestada
  const varias = curvas.length > 1
  const marcas = [...new Set(todos.map((p) => p.marca))]
  const proveedores = [...new Set(todos.map((p) => p.proveedor).filter(Boolean))]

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

  const campo = (nombre: keyof typeof f) => ({
    value: f[nombre],
    onChange: (e: { target: { value: string } }) => setF({ ...f, [nombre]: e.target.value }),
  })
  const cambiar = (clave: string, cambio: Partial<Curva>) =>
    setCurvas((c) => c.map((x) => (x.clave === clave ? { ...x, ...cambio } : x)))

  function agregarCurva() {
    setCurvas((c) => {
      // Con dos o mas curvas todas necesitan nombre.
      const primeras = c.map((x, i) => (i === 0 && !x.nombre.trim() ? { ...x, nombre: letraLibre(c.map((y) => y.nombre)) } : x))
      return [...primeras, curvaNueva(letraLibre(primeras.map((x) => x.nombre)))]
    })
  }

  /** La fila a guardar de una curva, o el motivo por el que no se puede. */
  function fila(c: Curva, precio: number): FilaCurva | string {
    const cual = varias ? `Curva ${c.nombre.trim()}: ` : ''
    const composicion = c.tipo === 'cerrada' ? leerCurva(c.composicion) : null
    const talles = composicion ? composicion.map((x) => x.talle) : leerTalles(c.talles)
    if (c.tipo === 'cerrada' && !composicion?.length) return `${cual}agregá al menos un talle a la caja.`
    if (c.tipo === 'cerrada' && c.cajas === '') return `${cual}indicá las cajas disponibles.`
    if (!talles.length) return `${cual}indicá al menos un talle.`
    return {
      id: c.id,
      codigo: f.codigo.trim(),
      descripcion: f.descripcion.trim(),
      marca: f.marca.trim(),
      proveedor: f.proveedor.trim(),
      detalle: f.detalle.trim(),
      color: f.color.trim(),
      material: f.material.trim(),
      curva: c.nombre.trim(),
      talles,
      precio,
      composicion,
      pares_caja: composicion ? composicion.reduce((s, x) => s + x.cantidad, 0) : parseEntero(c.paresCaja) || null,
      cajas: composicion ? parseEntero(c.cajas) : null,
      cajas_antes: c.cajasAntes,
    }
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    const precio = parseEntero(f.precio)
    if (!f.codigo.trim() || !f.descripcion.trim() || !f.marca.trim()) return toast.error('Completá código, descripción y marca.')
    if (precio === null) return toast.error('Indicá el precio.')
    const nombres = curvas.map((c) => c.nombre.trim().toLowerCase())
    if (varias && nombres.some((n) => !n)) return toast.error('Poné un nombre a cada curva.')
    if (new Set(nombres).size !== nombres.length) return toast.error('Hay dos curvas con el mismo nombre.')
    const propias = new Set(grupo.map((p) => p.id))
    if (todos.some((p) => !propias.has(p.id) && claveModelo(p) === claveModelo(f))) {
      return toast.error('Ese producto ya existe: editalo y agregale la curva ahí.')
    }
    const filas: FilaCurva[] = []
    for (const c of curvas) {
      const r = fila(c, precio)
      if (typeof r === 'string') return toast.error(r.charAt(0).toUpperCase() + r.slice(1))
      filas.push(r)
    }

    setGuardando(true)
    try {
      const quitadas = grupo.map((p) => p.id).filter((id) => !curvas.some((c) => c.id === id))
      await guardarCurvas(filas, quitadas)
      if (fotoNueva !== undefined) await guardarImagen(f, fotoNueva)
      else if (!fotoActual && fotoAnterior && base) await copiarImagen(base, f)
      toast.success('Producto guardado.')
      onGuardado()
    } catch (err) {
      toast.error(mensaje(err))
      setGuardando(false)
    }
  }

  return (
    <>
      <Modal
        abierto
        titulo={base ? 'Editar producto' : 'Nuevo producto'}
        onCerrar={onCerrar}
        ancho="max-w-5xl"
        footer={
          <>
            <Button type="button" variant="outline" onClick={onCerrar}>Cancelar</Button>
            <Button type="submit" form="form-producto" disabled={guardando}>Guardar</Button>
          </>
        }
      >
        <form id="form-producto" onSubmit={guardar} className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="grid min-w-0 grid-cols-1 content-start gap-3 self-start sm:grid-cols-2">
              <Field label="Código"><Input autoFocus {...campo('codigo')} /></Field>
              <Field label="Descripción"><Input {...campo('descripcion')} /></Field>
              <Field label="Marca">
                <Input list="marcas" {...campo('marca')} />
                <datalist id="marcas">{marcas.map((m) => <option key={m} value={m} />)}</datalist>
              </Field>
              <Field label="Proveedor">
                <Input list="proveedores" {...campo('proveedor')} />
                <datalist id="proveedores">{proveedores.map((p) => <option key={p} value={p} />)}</datalist>
              </Field>
              <Field label="Color"><Input {...campo('color')} /></Field>
              <Field label="Material"><Input {...campo('material')} /></Field>
              <Field label="Precio por par (Gs.)" hint={varias ? 'El mismo para todas las curvas.' : undefined}>
                <Input inputMode="numeric" {...campo('precio')} />
              </Field>
              <Field label="Detalle" className="sm:col-span-2" hint="Descripción larga: se ve al abrir el producto en el catálogo.">
                <Textarea aria-label="Detalle" rows={3} maxLength={1000} {...campo('detalle')} />
              </Field>
          </div>

          <div className="min-w-0 space-y-4">
            <div className="space-y-3">
              {curvas.map((c) => {
                const talles = leerTalles(c.talles)
                const titulo = varias ? `Curva ${c.nombre || 'sin nombre'}` : 'Curva'
                return (
                  <fieldset key={c.clave} aria-label={titulo} className="grid min-w-0 grid-cols-1 gap-3 rounded-md border border-border p-3 sm:grid-cols-[minmax(0,0.6fr)_minmax(0,2.6fr)_minmax(0,1fr)]">
                    <div className="flex items-center justify-between gap-2 sm:col-span-3">
                      <p className="text-sm font-semibold">{titulo}</p>
                      {varias && (
                        <Button type="button" variant="ghost" size="sm" aria-label={`Quitar ${titulo}`} onClick={() => setCurvas((x) => x.filter((y) => y.clave !== c.clave))}>
                          <Trash2 /> Quitar
                        </Button>
                      )}
                    </div>
                    <Field label="Nombre" hint={varias ? undefined : 'Solo si hay más de una.'}>
                      <Input aria-label="Nombre de la curva" value={c.nombre} onChange={(e) => cambiar(c.clave, { nombre: e.target.value })} />
                    </Field>
                    <Field label="Tipo">
                      <Select aria-label="Tipo de curva" value={c.tipo} onChange={(e) => cambiar(c.clave, { tipo: e.target.value as Curva['tipo'] })}>
                        <option value="libre">Libre: la arma el cliente</option>
                        <option value="cerrada">Cerrada: caja armada, con stock</option>
                      </Select>
                    </Field>
                    {c.tipo === 'cerrada' ? (
                      <>
                        <Field label="Cajas disponibles">
                          <Input inputMode="numeric" aria-label="Cajas disponibles" value={c.cajas} onChange={(e) => cambiar(c.clave, { cajas: e.target.value })} />
                        </Field>
                        <Field label="Composición de la caja" className="min-w-0 sm:col-span-3">
                          <EditorCaja valor={c.composicion} onCambiar={(composicion) => cambiar(c.clave, { composicion })} />
                        </Field>
                      </>
                    ) : (
                      <>
                        <Field label="Talles" className="sm:col-span-2" hint={talles.length ? talles.join(' · ') : 'Ej.: 34-40 o P, M, G, GG'}>
                          <Input aria-label="Talles" value={c.talles} onChange={(e) => cambiar(c.clave, { talles: e.target.value })} />
                        </Field>
                        <Field label="Pares por caja" hint="Vacío: pares sueltos.">
                          <Input inputMode="numeric" aria-label="Pares por caja" value={c.paresCaja} onChange={(e) => cambiar(c.clave, { paresCaja: e.target.value })} />
                        </Field>
                      </>
                    )}
                  </fieldset>
                )
              })}
              <Button type="button" variant="outline" onClick={agregarCurva}>
                <Plus /> Agregar curva
              </Button>
            </div>

            <div role="group" aria-label="Foto del producto" className="flex items-center gap-3 rounded-md border border-border p-3">
              {foto ? (
                <button type="button" onClick={() => setVisor(true)} className="size-24 shrink-0 cursor-zoom-in overflow-hidden rounded-md border border-border bg-white" aria-label="Ampliar foto">
                  <img src={foto} alt="Foto del producto" className="size-full object-contain" />
                </button>
              ) : (
                <div className="flex size-24 shrink-0 items-center justify-center rounded-md border border-border bg-white">
                  <ImageOff className="size-6 text-neutral-300" aria-label="Sin foto" />
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold">Foto</p>
                <input
                  type="file"
                  accept="image/*"
                  aria-label="Foto"
                  className="max-w-full text-xs"
                  onChange={(e) => elegirFoto(e.target.files?.[0])}
                />
                <p className="text-xs text-muted-foreground">
                  {prestada ? 'Es la foto de otro material: se muestra hasta que subas la de este.' : 'Cada material puede tener la suya.'}
                </p>
                {propia && (
                  <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={() => setFotoNueva(null)}>Quitar foto</Button>
                )}
              </div>
            </div>
          </div>
        </form>
      </Modal>

      <VisorImagen src={visor ? (foto ?? null) : null} alt={`${f.codigo} ${f.descripcion}`} onCerrar={() => setVisor(false)} />
    </>
  )
}
