import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCarrito, vaciarCarrito } from '@/lib/carrito'
import { nroPedido } from '@/lib/format'

/** Avisa que lo que se haga va a sobrescribir un pedido ya guardado. */
export default function AvisoEdicion() {
  const { notaId, notaNumero } = useCarrito()
  if (!notaId) return null

  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-md border border-warning/50 bg-warning/10 px-4 py-2.5 text-sm">
      <Pencil className="size-4 shrink-0" />
      <p className="mr-auto">
        <strong>Editando pedido{notaNumero ? ` N° ${nroPedido(notaNumero)}` : ' guardado'}.</strong> Al guardar se reemplaza ese pedido.
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => confirm('Se descartan los cambios sin guardar. El pedido queda como estaba. ¿Seguir?') && vaciarCarrito()}
      >
        Cancelar edición
      </Button>
    </div>
  )
}
