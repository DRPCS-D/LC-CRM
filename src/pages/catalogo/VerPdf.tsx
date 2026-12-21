import { Download, Share2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Cargando, ErrorBox } from '@/components/ui/estado'
import { Modal } from '@/components/ui/modal'
import { obtenerNota } from '@/lib/catalogoDatos'
import { formatGs, nroPedido } from '@/lib/format'

interface Pdf {
  url: string
  archivo: File
  texto: string
}

function descargar(pdf: Pdf) {
  const a = document.createElement('a')
  a.href = pdf.url
  a.download = pdf.archivo.name
  a.click()
}

/**
 * Compartir el archivo usa el menu del telefono (ahi se elige WhatsApp). Solo
 * existe en navegadores que lo soportan y en paginas HTTPS o localhost; si no,
 * se descarga para adjuntarlo a mano.
 */
async function compartir(pdf: Pdf) {
  const datos = { files: [pdf.archivo], text: pdf.texto }
  if (navigator.canShare?.(datos)) {
    try {
      await navigator.share(datos)
      return
    } catch (e) {
      // Cerrar el menu sin elegir no es un error.
      if (e instanceof Error && e.name === 'AbortError') return
    }
  }
  descargar(pdf)
  toast.info('Este equipo no permite compartir el archivo. Se descargó: adjuntalo en WhatsApp.')
}

/** Genera el PDF de una nota guardada y lo muestra para compartir o descargar. */
export default function VerPdf({ notaId, onCerrar }: { notaId: string; onCerrar: () => void }) {
  const [pdf, setPdf] = useState<Pdf | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    let url = ''
    async function generar() {
      const [nota, respuesta, { generarNotaPdf }] = await Promise.all([
        obtenerNota(notaId),
        fetch('/nota-pedido.pdf'),
        import('@/lib/notaPdf'),
      ])
      if (!nota) throw new Error('El pedido ya no existe.')
      if (!respuesta.ok) throw new Error('No se encontró el formulario (public/nota-pedido.pdf).')
      const bytes = await generarNotaPdf(nota, await respuesta.arrayBuffer())
      if (!vigente) return
      const cliente = nota.cliente_nombre.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
      const archivo = new File([bytes as BlobPart], `Pedido-${nroPedido(nota.numero)}-${cliente}.pdf`, {
        type: 'application/pdf',
      })
      url = URL.createObjectURL(archivo)
      setPdf({
        url,
        archivo,
        texto: `Pedido ${nroPedido(nota.numero)} · ${nota.cliente_nombre} · ${nota.marca} · ${formatGs(nota.total)}`,
      })
    }
    generar().catch((e) => vigente && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      vigente = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [notaId])

  return (
    <Modal abierto titulo="Nota de pedido" onCerrar={onCerrar} ancho="max-w-4xl">
      {error ? (
        <ErrorBox mensaje={error} />
      ) : !pdf ? (
        <Cargando texto="Generando PDF…" />
      ) : (
        <div className="space-y-3">
          <iframe src={pdf.url} title="Vista previa del PDF" className="h-[65vh] w-full rounded-md border border-border" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => compartir(pdf)}><Share2 /> Compartir por WhatsApp</Button>
            <Button type="button" variant="outline" onClick={() => descargar(pdf)}><Download /> Descargar PDF</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
