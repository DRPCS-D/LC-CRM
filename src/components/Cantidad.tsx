import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'

const MAXIMO = 9999

/** Cantidad de un talle: - [n] +. El valor es texto; vacio se muestra como 0. */
export default function Cantidad({
  talle,
  compacto = false,
  nombre,
  valor,
  onCambiar,
  maximo = MAXIMO,
}: {
  /** Titulo sobre la casilla; en `compacto` no se dibuja (lo pone el encabezado de la tabla). */
  talle: string
  compacto?: boolean
  /** Para lectores de pantalla y pruebas, ej. "7101.201 NEGRO talle 35". */
  nombre: string
  valor: string
  onCambiar: (nuevo: string) => void
  maximo?: number
}) {
  const actual = Number(valor) || 0
  // Sin ceros adelante: asi se puede escribir encima del 0.
  const escribir = (t: string) => {
    const limpio = t.replace(/\D/g, '').replace(/^0+/, '').slice(0, 4)
    onCambiar(Number(limpio) > maximo ? String(maximo) : limpio)
  }
  const sumar = (paso: number) => onCambiar(String(Math.min(maximo, Math.max(0, actual + paso))))

  return (
    <div className="text-center text-xs text-muted-foreground">
      {!compacto && <p>{talle}</p>}
      <div className={`flex items-center ${compacto ? 'justify-center gap-0.5' : 'mt-1 gap-1'}`}>
        <Button type="button" variant="outline" size="icon" className={compacto ? 'size-7' : undefined} aria-label={`Restar ${nombre}`} disabled={actual === 0} onClick={() => sumar(-1)}>
          <Minus />
        </Button>
        <Input
          inputMode="numeric"
          className={`tabular px-1 text-center ${compacto ? 'h-7 w-9 text-xs' : 'w-12'} ${actual > 0 ? 'border-primary bg-primary/15 font-semibold text-foreground' : ''}`}
          aria-label={nombre}
          value={valor || '0'}
          onFocus={(e) => e.target.select()}
          onChange={(e) => escribir(e.target.value)}
        />
        <Button type="button" variant="outline" size="icon" className={compacto ? 'size-7' : undefined} aria-label={`Sumar ${nombre}`} disabled={actual >= maximo} onClick={() => sumar(1)}>
          <Plus />
        </Button>
      </div>
    </div>
  )
}
