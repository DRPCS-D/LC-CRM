/**
 * Nota de pedido en PDF: se dibuja ENCIMA del formulario original
 * (public/nota-pedido.pdf, vectorial). La unica modificacion al formato es la
 * grilla fija A/B de talles, que se tapa y se reemplaza por 12 columnas
 * "talle/cantidad".
 *
 * Las coordenadas estan en "pixeles de plano": el formulario ampliado 1,8
 * veces, con el origen arriba a la izquierda. Si cambia el formulario, hay que
 * revisarlas.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { CantidadTalle, Nota } from '@/lib/database.types'
import { formatFecha, formatMiles, nroPedido } from './format'

export const FILAS_POR_HOJA = 23
export const TALLES_POR_FILA = 12

const ESCALA = 1.8
// El formulario tiene PRECIO UNITARIO hasta el borde derecho; para sumar TOTAL se achican las columnas de talles.
const GRILLA = { x0: 863, x1: 1380, arriba: 197, cabecera: 248, abajo: 834 }
const IMPORTES = { total: 1476, borde: 1572 }
const ANCHO_TALLE = (GRILLA.x1 - GRILLA.x0) / TALLES_POR_FILA
const ALTO_FILA = (GRILLA.abajo - GRILLA.cabecera) / FILAS_POR_HOJA

const NEGRO = rgb(0.07, 0.07, 0.07)
const GRIS = rgb(0.883, 0.894, 0.89)
const BLANCO = rgb(1, 1, 1)
const ROJO = rgb(0.9, 0.2, 0.1)

export interface FilaPdf {
  pares: number | null
  codigo: string
  descripcion: string
  talles: CantidadTalle[]
  precio: number | null
  /** Pares por precio de la linea. */
  total: number | null
}

/** Una fila por producto; si tiene mas de 12 talles, sigue en la de abajo. */
export function filasDePedido(items: Nota['items']): FilaPdf[] {
  return items.flatMap((item) => {
    const filas: FilaPdf[] = []
    for (let i = 0; i < item.cantidades.length; i += TALLES_POR_FILA) {
      const primera = i === 0
      filas.push({
        pares: primera ? item.cantidades.reduce((s, c) => s + c.cantidad, 0) : null,
        codigo: primera ? item.codigo : '',
        descripcion: primera
          ? [
              item.descripcion,
              item.color,
              item.material,
              item.curva && `Curva ${item.curva}`,
              item.cajas && `${item.cajas} ${item.cajas === 1 ? 'caja' : 'cajas'} x ${item.cantidades.reduce((s, c) => s + c.cantidad, 0) / item.cajas}`,
            ]
              .filter(Boolean)
              .join(' - ')
          : '',
        talles: item.cantidades.slice(i, i + TALLES_POR_FILA),
        precio: primera ? item.precio : null,
        total: primera ? item.precio * item.cantidades.reduce((s, c) => s + c.cantidad, 0) : null,
      })
    }
    return filas
  })
}

/** Reparte las filas en hojas, sin partir un producto entre dos. */
export function paginar(filas: FilaPdf[]): FilaPdf[][] {
  const hojas: FilaPdf[][] = [[]]
  for (let i = 0; i < filas.length; ) {
    let fin = i + 1
    while (fin < filas.length && filas[fin].pares === null) fin++
    const grupo = filas.slice(i, fin)
    let hoja = hojas[hojas.length - 1]
    if (hoja.length && hoja.length + grupo.length > FILAS_POR_HOJA) hojas.push((hoja = []))
    hoja.push(...grupo)
    i = fin
  }
  return hojas
}

type Alineacion = 'izq' | 'centro' | 'der'

function dibujante(pagina: PDFPage, normal: PDFFont, negrita: PDFFont) {
  const alto = pagina.getHeight()
  const X = (x: number) => x / ESCALA
  const Y = (y: number) => alto - y / ESCALA
  const soportados = new Set(normal.getCharacterSet())
  /** Las fuentes estandar del PDF no tienen todos los caracteres (emojis, etc.). */
  const limpiar = (t: string) =>
    [...t.replace(/\s+/g, ' ')].map((c) => (soportados.has(c.codePointAt(0)!) ? c : '?')).join('')

  return {
    rect(x0: number, y0: number, x1: number, y1: number, color = BLANCO) {
      pagina.drawRectangle({ x: X(x0), y: Y(y1), width: X(x1 - x0), height: X(y1 - y0), color })
    },
    linea(x0: number, y0: number, x1: number, y1: number) {
      pagina.drawLine({ start: { x: X(x0), y: Y(y0) }, end: { x: X(x1), y: Y(y1) }, thickness: 0.65, color: NEGRO })
    },
    /** `y` es el centro del renglon. El texto que no entra en `ancho` se achica y, si no alcanza, se corta. */
    texto(
      texto: string,
      x: number,
      y: number,
      { tam = 8.5, ancho = 0, al = 'izq' as Alineacion, bold = false, color = NEGRO } = {},
    ) {
      const fuente = bold ? negrita : normal
      let t = limpiar(texto)
      if (!t) return
      let cuerpo = tam
      const medir = () => fuente.widthOfTextAtSize(t, cuerpo)
      if (ancho) {
        while (medir() > X(ancho) && cuerpo > 6) cuerpo -= 0.25
        if (medir() > X(ancho)) {
          while (t.length > 1 && fuente.widthOfTextAtSize(`${t}…`, cuerpo) > X(ancho)) t = t.slice(0, -1)
          t = `${t.trimEnd()}…`
        }
      }
      const w = medir()
      const px = X(x) - (al === 'centro' ? w / 2 : al === 'der' ? w : 0)
      pagina.drawText(t, { x: px, y: Y(y) - cuerpo * 0.36, size: cuerpo, font: fuente, color })
    },
  }
}

type Dibujante = ReturnType<typeof dibujante>

function dibujarGrilla(d: Dibujante) {
  const { x0, x1, arriba, cabecera, abajo } = GRILLA
  const { total, borde } = IMPORTES
  // Se tapa todo, hasta el PRECIO UNITARIO impreso, y se redibuja con la columna TOTAL.
  d.rect(x0, arriba - 1, borde + 1.5, abajo + 1)
  for (let i = 1; i < TALLES_POR_FILA; i += 2) {
    d.rect(x0 + i * ANCHO_TALLE, cabecera, x0 + (i + 1) * ANCHO_TALLE, abajo, GRIS)
  }
  d.linea(x0, arriba, borde, arriba)
  for (let f = 0; f <= FILAS_POR_HOJA; f++) d.linea(x0, cabecera + f * ALTO_FILA, borde, cabecera + f * ALTO_FILA)
  for (const x of [x0, x1, total, borde]) d.linea(x, arriba, x, abajo)
  for (let i = 1; i < TALLES_POR_FILA; i++) d.linea(x0 + i * ANCHO_TALLE, cabecera, x0 + i * ANCHO_TALLE, abajo)
  d.texto('TALLE / CANTIDAD', (x0 + x1) / 2, (arriba + cabecera) / 2, { tam: 11, al: 'centro', bold: true })
  d.texto('PRECIO', (x1 + total) / 2, 211, { tam: 9.5, al: 'centro', bold: true })
  d.texto('UNITARIO', (x1 + total) / 2, 233, { tam: 9.5, al: 'centro', bold: true })
  d.texto('TOTAL', (total + borde) / 2, (arriba + cabecera) / 2, { tam: 10.5, al: 'centro', bold: true })
}

function dibujarDatos(d: Dibujante, nota: Nota) {
  // Linea de arriba de cada campo del encabezado
  const campo = (t: string, x: number, y: number, ancho: number) => d.texto(t, x, y, { ancho, tam: 9 })
  campo(nota.cliente_nombre, 176, 87, 276)
  campo(nota.ruc, 498, 87, 132)
  const [dia, mes, anio] = formatFecha(nota.fecha).split('/')
  d.texto(dia, 714, 87, { al: 'centro', tam: 9 })
  d.texto(mes, 770, 87, { al: 'centro', tam: 9 })
  d.texto(anio, 827, 87, { al: 'centro', tam: 9 })
  campo(nota.entrega, 922, 87, 124)
  campo(nota.direccion, 193, 124, 262)
  campo(nota.ciudad, 520, 124, 114)
  campo(nota.forma_pago, 755, 124, 120)
  campo(nota.vendedor, 962, 124, 84)

  // El formulario trae impreso "0000001": se tapa con el numero real.
  d.rect(1010, 160, 1110, 188)
  d.texto(nroPedido(nota.numero), 1059, 174, { al: 'centro', tam: 11.5, color: ROJO })

  if (nota.estado !== 'aprobado') {
    d.texto('PENDIENTE DE APROBACIÓN', 560, 174, { al: 'centro', tam: 15, bold: true, color: ROJO })
  }

  d.texto(nota.marca, 182, 877, { ancho: 268, tam: 9.5, bold: true })

  // Observaciones: el renglon de "OBS." y los dos renglones enteros de abajo.
  const renglones = [
    { x: 498, y: 877, largo: 55 },
    { x: 114, y: 902, largo: 125 },
    { x: 114, y: 927, largo: 125 },
  ]
  const palabras = nota.obs.split(/\s+/).filter(Boolean)
  renglones.forEach((r, i) => {
    let linea = ''
    while (palabras.length && (!linea || `${linea} ${palabras[0]}`.length <= r.largo)) {
      linea = linea ? `${linea} ${palabras.shift()}` : palabras.shift()!
    }
    if (i === renglones.length - 1 && palabras.length) linea = `${linea} ${palabras.join(' ')}`
    d.texto(linea, r.x, r.y, { ancho: 838 - r.x })
  })
}

function dibujarFilas(d: Dibujante, filas: FilaPdf[]) {
  filas.forEach((fila, i) => {
    const y = GRILLA.cabecera + i * ALTO_FILA + ALTO_FILA / 2
    if (fila.pares !== null) d.texto(String(fila.pares), 196, y, { al: 'centro', bold: true, ancho: 50 })
    d.texto(fila.codigo, 232, y, { ancho: 146 })
    d.texto(fila.descripcion, 391, y, { ancho: 466 })
    fila.talles.forEach((c, j) => {
      d.texto(`${c.talle}/${c.cantidad}`, GRILLA.x0 + j * ANCHO_TALLE + ANCHO_TALLE / 2, y, {
        al: 'centro',
        ancho: ANCHO_TALLE - 4,
      })
    })
    if (fila.precio !== null) d.texto(formatMiles(fila.precio), IMPORTES.total - 6, y, { al: 'der', ancho: 86 })
    if (fila.total !== null) d.texto(formatMiles(fila.total), IMPORTES.borde - 6, y, { al: 'der', ancho: 86 })
  })
}

export async function generarNotaPdf(nota: Nota, plantilla: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  const origen = await PDFDocument.load(plantilla)
  const doc = await PDFDocument.create()
  doc.setTitle(`Pedido ${nroPedido(nota.numero)} - ${nota.cliente_nombre}`)
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)
  const [formulario] = await doc.embedPdf(origen, [0])

  const hojas = paginar(filasDePedido(nota.items))
  hojas.forEach((filas, n) => {
    const pagina = doc.addPage([formulario.width, formulario.height])
    pagina.drawPage(formulario)
    const d = dibujante(pagina, normal, negrita)
    dibujarGrilla(d)
    dibujarDatos(d, nota)
    dibujarFilas(d, filas)
    const ultima = n === hojas.length - 1
    d.texto(ultima ? formatMiles(nota.total) : 'Continúa…', 1566, 858, { al: 'der', tam: 11, bold: true, ancho: 186 })
    // El total del recuadro ya es con descuento; al lado va de donde sale.
    if (ultima && nota.descuento > 0) {
      const porcentaje = String(nota.descuento).replace('.', ',')
      d.texto(`Subtotal  ${formatMiles(nota.subtotal)}`, 1362, 849, { al: 'der', tam: 9 })
      d.texto(`Descuento ${porcentaje} %  -${formatMiles(nota.subtotal - nota.total)}`, 1362, 869, { al: 'der', tam: 9 })
    }
    if (hojas.length > 1) // Debajo de los renglones de observaciones, que ya estan en la mitad izquierda.
    d.texto(`${n + 1} de ${hojas.length}`, 114, 958, { tam: 9, bold: true })
  })
  return doc.save()
}
