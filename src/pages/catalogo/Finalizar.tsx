import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { ClienteSelector } from '@/components/ClienteSelector'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Field, Input, Textarea } from '@/components/ui/field'
import { useAuth } from '@/hooks/useAuth'
import { notasPedido, useClientes } from '@/hooks/useDatos'
import { cambiarCarrito, itemsDe, leerDescuento, paresDe, problemaDeLinea, totales, useCarrito, vaciarCarrito, type Cabecera } from '@/lib/carrito'
import { nombreVariante } from '@/lib/catalogo'
import { enviarNota, guardarNota, obtenerNota } from '@/lib/catalogoDatos'
import { formatGs } from '@/lib/format'
import AvisoEdicion from './AvisoEdicion'
import VerPdf from './VerPdf'

export default function Finalizar() {
  const carrito = useCarrito()
  const { usuario, esAdmin } = useAuth()
  const { data: clientes } = useClientes()
  const navegar = useNavigate()
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState<string | null>(null)
  const [sinCliente, setSinCliente] = useState(false)
  const { cab, lineas } = carrito
  const { pares, subtotal, rebaja, total } = totales(carrito)
  const cliente = clientes.find((c) => c.id === cab.cliente_id) ?? null
  // Al editar una nota ya enviada no hay que volver a enviarla.
  const [yaEnviado, setYaEnviado] = useState(false)

  useEffect(() => {
    if (!carrito.notaId) return
    obtenerNota(carrito.notaId).then(
      (n) => setYaEnviado(n?.estado === 'enviado'),
      (e) => toast.error(String(e?.message ?? e)),
    )
  }, [carrito.notaId])

  // El vendedor de la nota arranca siendo quien la carga.
  const nombreUsuario = usuario?.nombre ?? ''
  useEffect(() => {
    if (nombreUsuario && !cab.vendedor && !carrito.notaId) cambiarCarrito((c) => ({ ...c, cab: { ...c.cab, vendedor: nombreUsuario } }))
  }, [nombreUsuario, cab.vendedor, carrito.notaId])

  // Ya guardado: el carrito quedo vacio y solo falta mostrar el PDF.
  if (guardado) return <VerPdf notaId={guardado} onCerrar={() => navegar('/catalogo/notas')} />

  if (!lineas.length || lineas.some((l) => problemaDeLinea(l))) return <Navigate to="/catalogo/carrito" replace />

  const campo = (nombre: Exclude<keyof Cabecera, 'cliente_id'>) => ({
    'aria-label': nombre,
    value: cab[nombre],
    onChange: (e: { target: { value: string } }) => cambiarCarrito((c) => ({ ...c, cab: { ...c.cab, [nombre]: e.target.value } })),
  })

  async function guardar(e: FormEvent | null, enviar: boolean) {
    e?.preventDefault()
    if (!cliente) {
      setSinCliente(true)
      return toast.error('Elegí el cliente de la lista.')
    }
    if (!cab.fecha) return toast.error('Completá la fecha del pedido.')
    setGuardando(true)
    try {
      const id = await guardarNota(
        { ...cab, marca: carrito.marca, descuento: esAdmin ? leerDescuento(carrito.descuento) : 0, items: itemsDe(lineas) },
        carrito.notaId ?? undefined,
        carrito.claveGuardado,
      )
      // Si falla el envio, el pedido igual quedo guardado como borrador.
      try {
        if (enviar) await enviarNota(id)
        toast.success(enviar ? 'Pedido guardado y enviado.' : 'Pedido guardado.')
      } catch (err) {
        toast.error(`Se guardó, pero no se pudo enviar: ${err instanceof Error ? err.message : err}`)
      }
      notasPedido.refetch()
      setGuardado(id)
      vaciarCarrito()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={(e) => guardar(e, false)} className="space-y-4" noValidate>
      <AvisoEdicion />
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Finalizar pedido · {carrito.marca}</h1>
        <Link to="/catalogo/carrito" className="text-sm text-muted-foreground hover:text-foreground">Volver al carrito</Link>
      </div>

      <Card>
        <CardHeader title="Cliente" />
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Cliente" className="sm:col-span-2 lg:col-span-4">
            <ClienteSelector
              clientes={clientes}
              valor={cliente}
              invalido={sinCliente && !cliente}
              onCambiar={(c) => {
                setSinCliente(false)
                cambiarCarrito((k) => ({ ...k, cab: { ...k.cab, cliente_id: c?.id ?? null, ciudad: c && !k.cab.ciudad ? (c.ciudad ?? '') : k.cab.ciudad } }))
              }}
            />
          </Field>
          <Field label="RUC"><Input {...campo('ruc')} /></Field>
          <Field label="Ciudad"><Input {...campo('ciudad')} /></Field>
          <Field label="Dirección" className="sm:col-span-2"><Input {...campo('direccion')} /></Field>
          <Field label="Fecha del pedido"><Input type="date" {...campo('fecha')} /></Field>
          <Field label="Entrega"><Input {...campo('entrega')} /></Field>
          <Field label="Forma de pago" className="sm:col-span-2"><Input {...campo('forma_pago')} /></Field>
          <Field label="Vendedor" className="sm:col-span-2"><Input {...campo('vendedor')} /></Field>
          <Field label="Observaciones" className="sm:col-span-2 lg:col-span-4" hint="Entran unas 3 líneas en el formulario.">
            <Textarea maxLength={300} {...campo('obs')} />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Resumen" />
        <CardBody className="space-y-3 text-sm">
          <ul className="divide-y divide-border">
            {lineas.map((l) => (
              <li key={l.clave} className="flex gap-3 py-1.5">
                <span className="mr-auto">
                  <span className="tabular">{l.codigo}</span> {l.descripcion} · {nombreVariante(l)}
                </span>
                <span className="tabular whitespace-nowrap text-muted-foreground">{paresDe(l)} pares</span>
                <span className="tabular w-28 whitespace-nowrap text-right">{formatGs(paresDe(l) * l.precio)}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border pt-3">
            <Field label="Descuento (%)" className="w-40" hint={esAdmin ? undefined : 'Solo lo carga el admin.'}>
              <Input
                inputMode="decimal"
                aria-label="Descuento"
                disabled={!esAdmin}
                value={carrito.descuento}
                onChange={(e) => cambiarCarrito((c) => ({ ...c, descuento: e.target.value.replace(/[^\d.,]/g, '').slice(0, 5) }))}
              />
            </Field>
            <dl className="tabular grid grid-cols-[auto_auto] gap-x-6 gap-y-1 text-right">
              <dt className="text-muted-foreground">{pares} pares · Subtotal</dt>
              <dd>{formatGs(subtotal)}</dd>
              {rebaja > 0 && (
                <>
                  <dt className="text-muted-foreground">Descuento {String(leerDescuento(carrito.descuento)).replace('.', ',')} %</dt>
                  <dd>−{formatGs(rebaja)}</dd>
                </>
              )}
              <dt className="font-semibold">Total</dt>
              <dd className="font-semibold">{formatGs(total)}</dd>
            </dl>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="submit" variant={yaEnviado ? 'primary' : 'outline'} disabled={guardando}>
              {yaEnviado ? 'Guardar cambios' : 'Guardar borrador'}
            </Button>
            {!yaEnviado && (
              <Button type="button" disabled={guardando} onClick={() => guardar(null, true)}>
                Guardar y enviar
              </Button>
            )}
          </div>
        </CardBody>
      </Card>
    </form>
  )
}
