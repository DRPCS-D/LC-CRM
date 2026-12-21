import { Check, ClipboardList, FileText, Pencil, Plus, Search, Send, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Cargando, ErrorBox, Vacio } from '@/components/ui/estado'
import { Field, Input } from '@/components/ui/field'
import { ConfirmModal, Modal } from '@/components/ui/modal'
import { useAuth } from '@/hooks/useAuth'
import { notasPedido, productos as recursoProductos, useNotasPedido } from '@/hooks/useDatos'
import { editarNotaEnCarrito, leerDescuento, useCarrito, vaciarCarrito } from '@/lib/carrito'
import { aprobarNota, devolverNota, eliminarNota, enviarNota, obtenerNota } from '@/lib/catalogoDatos'
import type { EstadoNota, ResumenNota } from '@/lib/database.types'
import { formatFecha, formatGs, normalizar, nroPedido } from '@/lib/format'
import VerPdf from './VerPdf'

const ESTADOS: Record<EstadoNota, { nombre: string; clase: string }> = {
  borrador: { nombre: 'Borrador', clase: 'bg-secondary text-muted-foreground' },
  enviado: { nombre: 'Enviado', clase: 'bg-warning/15 text-foreground' },
  aprobado: { nombre: 'Aprobado', clase: 'bg-success/15 text-success' },
}

const MAX_VISIBLES = 200
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

function Aprobar({ nota, onCerrar, onAprobado }: { nota: ResumenNota; onCerrar: () => void; onAprobado: () => void }) {
  const [descuento, setDescuento] = useState(nota.descuento ? String(nota.descuento).replace('.', ',') : '')
  const [guardando, setGuardando] = useState(false)
  const total = nota.subtotal - Math.round((nota.subtotal * leerDescuento(descuento)) / 100)

  async function aprobar() {
    setGuardando(true)
    try {
      await aprobarNota(nota.id, leerDescuento(descuento))
      toast.success('Pedido aprobado.')
      onAprobado()
    } catch (e) {
      toast.error(mensaje(e))
      setGuardando(false)
    }
  }

  return (
    <Modal
      abierto
      titulo={`Aprobar pedido ${nroPedido(nota.numero)}`}
      descripcion="Una vez aprobado no se puede modificar ni eliminar."
      onCerrar={onCerrar}
      ancho="max-w-md"
      footer={
        <>
          <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
          <Button onClick={aprobar} disabled={guardando}><Check /> Aprobar</Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>{nota.cliente_nombre} · {nota.total_pares} pares</p>
        <Field label="Descuento (%)" className="w-40">
          <Input
            inputMode="decimal"
            aria-label="Descuento al aprobar"
            value={descuento}
            onChange={(e) => setDescuento(e.target.value.replace(/[^\d.,]/g, '').slice(0, 5))}
          />
        </Field>
        <p className="tabular">
          Subtotal {formatGs(nota.subtotal)} · Total <strong>{formatGs(total)}</strong>
        </p>
      </div>
    </Modal>
  )
}

/** Notas de pedido: enviar, aprobar o devolver (admin) y compartir el PDF. */
export default function Notas() {
  const { data: notas, loading, error } = useNotasPedido()
  const { usuario, esAdmin, rol } = useAuth()
  const carrito = useCarrito()
  const navegar = useNavigate()
  const [buscar, setBuscar] = useState('')
  const [pdfDe, setPdfDe] = useState<string | null>(null)
  const [borrando, setBorrando] = useState<ResumenNota | null>(null)
  const [aprobando, setAprobando] = useState<ResumenNota | null>(null)

  const puedeCargar = rol === 'admin' || rol === 'vendedor'
  /** El admin toca cualquiera; el vendedor, las suyas. Aprobada no la toca nadie. */
  const puedeTocar = (n: ResumenNota) => puedeCargar && n.estado !== 'aprobado' && (esAdmin || n.usuario_id === usuario?.id)

  if (loading && notas.length === 0) return <Cargando />
  if (error && notas.length === 0) return <ErrorBox mensaje={error} />

  const q = normalizar(buscar)
  const filtradas = q
    ? notas.filter((n) => normalizar(`${n.cliente_nombre} ${nroPedido(n.numero)} ${n.marca} ${n.usuario?.username ?? ''}`).includes(q))
    : notas

  /** Ejecuta un cambio de estado y refresca la lista, haya salido bien o no. */
  async function ejecutar(accion: Promise<void>, exito: string) {
    try {
      await accion
      toast.success(exito)
    } catch (e) {
      toast.error(mensaje(e))
    }
    notasPedido.refetch()
  }

  /** Carga la nota en el carrito para editarla. */
  async function editar(id: string) {
    if (carrito.notaId !== id) {
      if (carrito.lineas.length && !confirm('El carrito tiene productos que se van a descartar. ¿Seguir?')) return
      const [nota] = await Promise.all([obtenerNota(id), recursoProductos.refetch()])
      if (!nota) return toast.error('El pedido ya no existe.')
      editarNotaEnCarrito(nota, recursoProductos.get())
    }
    navegar('/catalogo/carrito')
  }

  /** Si la nota que cambio estaba cargada en el carrito, ese carrito ya no sirve. */
  const soltarCarrito = (id: string) => {
    if (carrito.notaId === id) vaciarCarrito()
  }

  async function borrar() {
    if (!borrando) return
    try {
      await eliminarNota(borrando.id)
      soltarCarrito(borrando.id)
      setBorrando(null)
    } catch (e) {
      toast.error(mensaje(e))
    }
    notasPedido.refetch()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="w-64 pl-9" aria-label="Buscar pedidos" placeholder="Cliente, N° o marca…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        </div>
        {puedeCargar && (
          <Link to="/catalogo" className="ml-auto">
            <Button><Plus /> Nuevo pedido</Button>
          </Link>
        )}
      </div>

      <Card className="divide-y divide-border">
        {filtradas.length === 0 && <Vacio icono={ClipboardList} titulo={q ? 'Sin resultados' : 'Todavía no hay pedidos'} />}
        {filtradas.slice(0, MAX_VISIBLES).map((n) => (
          <div key={n.id} data-nota={n.numero} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <div className="mr-auto min-w-0">
              <p className="text-sm font-medium">
                {n.cliente_nombre}
                <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] ${ESTADOS[n.estado].clase}`}>{ESTADOS[n.estado].nombre}</span>
              </p>
              <p className="tabular text-xs text-muted-foreground">
                N° {nroPedido(n.numero)} · {formatFecha(n.fecha)} · {n.marca} · {n.total_pares} pares
                {n.descuento > 0 && ` · desc. ${String(n.descuento).replace('.', ',')} %`}
                {(esAdmin || rol === 'supervisor') && n.usuario && ` · ${n.usuario.username}`}
              </p>
            </div>
            <span className="tabular text-sm font-semibold">{formatGs(n.total)}</span>
            <div className="flex flex-wrap items-center gap-1">
              {n.estado === 'borrador' && puedeTocar(n) && (
                <Button variant="outline" size="sm" onClick={() => ejecutar(enviarNota(n.id), 'Pedido enviado.')}>
                  <Send /> Enviar
                </Button>
              )}
              {esAdmin && n.estado !== 'aprobado' && (
                <Button size="sm" onClick={() => setAprobando(n)}><Check /> Aprobar</Button>
              )}
              {esAdmin && n.estado === 'enviado' && (
                <Button variant="ghost" size="sm" onClick={() => ejecutar(devolverNota(n.id), 'Pedido devuelto a borrador.')}>
                  <Undo2 /> Devolver
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setPdfDe(n.id)}><FileText /> PDF</Button>
              {puedeTocar(n) && (
                <>
                  <Button variant="ghost" size="icon" aria-label="Editar pedido" onClick={() => editar(n.id).catch((e) => toast.error(mensaje(e)))}>
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label="Eliminar pedido" onClick={() => setBorrando(n)}>
                    <Trash2 />
                  </Button>
                </>
              )}
            </div>
          </div>
        ))}
        {filtradas.length > MAX_VISIBLES && (
          <p className="px-4 py-2 text-xs text-muted-foreground">Mostrando {MAX_VISIBLES} de {filtradas.length}. Usá la búsqueda para ver el resto.</p>
        )}
      </Card>

      {pdfDe && <VerPdf notaId={pdfDe} onCerrar={() => setPdfDe(null)} />}

      {aprobando && (
        <Aprobar
          nota={aprobando}
          onCerrar={() => setAprobando(null)}
          onAprobado={() => {
            soltarCarrito(aprobando.id)
            setAprobando(null)
            notasPedido.refetch()
          }}
        />
      )}

      <ConfirmModal
        abierto={Boolean(borrando)}
        titulo="Eliminar pedido"
        mensaje={<>Se elimina el pedido de <strong>{borrando?.cliente_nombre}</strong>.</>}
        palabra="eliminar"
        onConfirmar={borrar}
        onCancelar={() => setBorrando(null)}
      />
    </div>
  )
}
