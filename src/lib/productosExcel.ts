/** Importacion de productos desde Excel y plantilla. `exceljs` se carga solo al usarlo. */
import type { CantidadTalle, DatosProducto, Producto } from '@/lib/database.types'
import { normalizar, parseEntero } from './format'
import { ordenarTalles } from './talles'

type Columna = 'codigo' | 'descripcion' | 'detalle' | 'marca' | 'proveedor' | 'color' | 'material' | 'curva' | 'paresCaja' | 'cajas' | 'precio'

/** Nombres aceptados para cada columna (sin tildes, minusculas, sin espacios). */
const ALIAS: Record<Columna, string[]> = {
  codigo: ['codigo', 'cod', 'referencia', 'ref'],
  descripcion: ['descripcion', 'producto'],
  detalle: ['detalle', 'descripcionlarga'],
  marca: ['marca'],
  proveedor: ['proveedor'],
  color: ['color'],
  material: ['material'],
  curva: ['curva'],
  paresCaja: ['paresporcaja', 'parescaja', 'totalporcaja'],
  cajas: ['cajas', 'stock', 'cajasdisponibles'],
  precio: ['precio', 'preciounitario', 'preciogs'],
}
const OBLIGATORIAS: Columna[] = ['codigo', 'descripcion', 'marca', 'precio']
const ENCABEZADOS = ['Codigo', 'Descripcion', 'Detalle', 'Marca', 'Proveedor', 'Color', 'Material', 'Curva', 'Pares por caja', 'Cajas', 'Precio']

export interface Lectura {
  productos: DatosProducto[]
  errores: { fila: number; motivo: string }[]
}

export const claveProducto = (p: Pick<DatosProducto, 'marca' | 'codigo' | 'color' | 'material' | 'curva'>) =>
  [p.marca, p.codigo, p.color, p.material, p.curva].map((s) => s.trim().toLowerCase()).join('|')

function textoDeCelda(v: unknown): string {
  if (v === null || v === undefined || v instanceof Date) return ''
  if (typeof v === 'object') {
    const o = v as { text?: unknown; richText?: { text: string }[]; result?: unknown }
    if (o.richText) return o.richText.map((r) => r.text).join('').trim()
    return textoDeCelda(o.text ?? o.result)
  }
  return String(v).trim()
}

const clave = (s: string) => normalizar(s).replace(/[^a-z0-9]/g, '')

/** Entero >= 0 de una celda; null si esta vacia o no es un numero entero. */
function enteroDe(v: unknown): number | null {
  const t = textoDeCelda(v)
  return /^\d{1,6}$/.test(t) ? Number(t) : null
}

/**
 * Convierte las celdas de la hoja en productos, una fila por producto y curva.
 * Los talles son las columnas que siguen a "Precio": con numeros la fila es una
 * curva cerrada; con 'x', talles disponibles para que la arme el cliente.
 */
export function productosDeMatriz(matriz: unknown[][]): Lectura | { error: string } {
  const filas = Array.from(matriz, (f) => f ?? [])
  const iEnc = filas.findIndex((f) => f.some((c) => ALIAS.codigo.includes(clave(textoDeCelda(c)))))
  if (iEnc < 0) return { error: 'No se encontró la columna "Codigo". Usá la plantilla.' }
  const encabezado = Array.from(filas[iEnc])
  const enc = encabezado.map((c) => clave(textoDeCelda(c)))
  const col = (c: Columna) => enc.findIndex((e) => ALIAS[c].includes(e))
  const faltan = OBLIGATORIAS.filter((c) => col(c) < 0)
  if (faltan.length) return { error: `Faltan columnas: ${faltan.join(', ')}.` }

  if (encabezado.slice(col('precio') + 1).some((c) => c instanceof Date)) {
    return { error: 'Excel convirtió un talle en fecha. Poné los encabezados de talle como texto.' }
  }
  const conocidas = new Set(Object.values(ALIAS).flat())
  const columnasTalle = encabezado
    .map((c, i) => ({ talle: textoDeCelda(c).toUpperCase(), i }))
    .filter(({ talle, i }) => i > col('precio') && talle && !conocidas.has(enc[i]))
  if (!columnasTalle.length) return { error: 'Faltan las columnas de talles después de "Precio".' }

  const productos = new Map<string, DatosProducto>()
  const errores: Lectura['errores'] = []
  // El precio es el mismo para todas las curvas de un producto.
  const precios = new Map<string, number>()
  filas.slice(iEnc + 1).forEach((f, i) => {
    const fila = iEnc + 2 + i
    const celda = (c: Columna) => (col(c) < 0 ? null : f[col(c)])
    const dato = (c: Columna) => textoDeCelda(celda(c))
    const marcadas = columnasTalle
      .map(({ talle, i }) => ({ talle, valor: textoDeCelda(f[i]) }))
      .filter((t) => t.valor && t.valor !== '0')
    if (!marcadas.length && (Object.keys(ALIAS) as Columna[]).every((c) => !dato(c))) return

    const celdaPrecio = celda('precio')
    const precio = typeof celdaPrecio === 'number' ? Math.round(celdaPrecio) : parseEntero(dato('precio'))
    const libres = marcadas.filter((t) => t.valor.toLowerCase() === 'x').length
    const composicion: CantidadTalle[] | null = libres
      ? null
      : marcadas.map((t) => ({ talle: t.talle, cantidad: Number(t.valor) }))
    const total = composicion?.reduce((s, c) => s + c.cantidad, 0)
    const paresCaja = enteroDe(celda('paresCaja'))
    const cajas = enteroDe(celda('cajas'))

    const falta = !dato('codigo')
      ? 'Falta el código.'
      : !dato('descripcion')
        ? 'Falta la descripción.'
        : !dato('marca')
          ? 'Falta la marca.'
          : precio === null || precio < 0
            ? 'Falta el precio o no es válido.'
            : !marcadas.length
              ? 'No tiene ningún talle marcado.'
              : libres && libres !== marcadas.length
                ? 'Mezcla "x" y cantidades en los talles.'
                : composicion?.some((c) => !Number.isInteger(c.cantidad) || c.cantidad < 0)
                  ? 'Las cantidades por talle tienen que ser números enteros o "x".'
                  : dato('paresCaja') && !paresCaja
                    ? '"Pares por caja" no es un número válido.'
                    : composicion && cajas === null
                      ? 'Falta la cantidad de cajas.'
                      : composicion && paresCaja && paresCaja !== total
                        ? `La curva suma ${total} pares y "Pares por caja" dice ${paresCaja}.`
                        : !composicion && dato('cajas')
                          ? 'La curva libre no lleva cajas en stock.'
                          : null
    if (falta || precio === null) {
      errores.push({ fila, motivo: falta ?? 'Precio no válido.' })
      return
    }

    const p: DatosProducto = {
      codigo: dato('codigo'),
      descripcion: dato('descripcion'),
      marca: dato('marca'),
      proveedor: dato('proveedor'),
      detalle: dato('detalle'),
      color: dato('color'),
      material: dato('material'),
      curva: dato('curva'),
      talles: composicion ? composicion.map((c) => c.talle) : ordenarTalles(marcadas.map((t) => t.talle)),
      precio,
      composicion,
      pares_caja: composicion ? total! : paresCaja,
      cajas: composicion ? cajas : null,
    }
    const k = claveProducto(p)
    const modelo = claveProducto({ ...p, curva: '' })
    if ((precios.get(modelo) ?? p.precio) !== p.precio) {
      errores.push({ fila, motivo: 'Precio distinto al de otra curva del mismo producto.' })
      return
    }
    precios.set(modelo, p.precio)
    if (productos.has(k)) errores.push({ fila, motivo: 'Repite otra fila: para otra curva, completá la columna "Curva".' })
    else productos.set(k, p)
  })
  return { productos: [...productos.values()], errores }
}

export async function leerExcel(archivo: File): Promise<Lectura | { error: string }> {
  if (!/\.xlsx$/i.test(archivo.name)) return { error: 'El archivo tiene que ser un Excel .xlsx.' }
  const { default: ExcelJS } = await import('exceljs')
  const libro = new ExcelJS.Workbook()
  try {
    await libro.xlsx.load(await archivo.arrayBuffer())
  } catch {
    return { error: 'No se pudo leer el archivo. Verificá que sea un Excel .xlsx válido.' }
  }
  const hoja = libro.worksheets[0]
  if (!hoja) return { error: 'El archivo no tiene hojas.' }
  const matriz: unknown[][] = []
  hoja.eachRow((fila) => {
    matriz[fila.number - 1] = (fila.values as unknown[]).slice(1)
  })
  return productosDeMatriz(matriz)
}

/** Compara con lo cargado: cuantos son nuevos y cuantos se actualizan. */
export function resumenImportacion(productos: DatosProducto[], existentes: Producto[]) {
  const claves = new Set(existentes.map(claveProducto))
  const actualizar = productos.filter((p) => claves.has(claveProducto(p))).length
  return { nuevos: productos.length - actualizar, actualizar }
}

/** Una curva cuyo stock cambiaría al importar y que tiene cajas apartadas en pedidos. */
export interface ConflictoStock {
  clave: string
  nombre: string
  enApp: number
  enExcel: number
  enPedidos: number
}

/** `enPedidos`: cajas que los pedidos tienen descontadas, por id de producto. */
export function conflictosDeStock(importados: DatosProducto[], existentes: Producto[], enPedidos: Map<string, number>): ConflictoStock[] {
  const actuales = new Map(existentes.map((p) => [claveProducto(p), p]))
  return importados.flatMap((p) => {
    const clave = claveProducto(p)
    const actual = actuales.get(clave)
    const pedidas = actual && enPedidos.get(actual.id)
    if (!actual || !pedidas || p.cajas === null || actual.cajas === null || p.cajas === actual.cajas) return []
    const nombre = [p.codigo, p.color, p.material, p.curva && `Curva ${p.curva}`].filter(Boolean).join(' · ')
    return [{ clave, nombre, enApp: actual.cajas, enExcel: p.cajas, enPedidos: pedidas }]
  })
}

/** La importación con las cajas de la app en las curvas indicadas. */
export function conservarStock(importados: DatosProducto[], conflictos: ConflictoStock[]): DatosProducto[] {
  const enApp = new Map(conflictos.map((c) => [c.clave, c.enApp]))
  return importados.map((p) => ({ ...p, cajas: enApp.get(claveProducto(p)) ?? p.cajas }))
}

export async function descargarPlantilla(): Promise<void> {
  const { default: ExcelJS } = await import('exceljs')
  const libro = new ExcelJS.Workbook()
  const hoja = libro.addWorksheet('Productos')
  const talles = ['34', '35', '36', '37', '38', '39', '40']
  const anchos = [14, 34, 44, 16, 18, 12, 12, 10, 15, 8, 12]
  hoja.columns = [...ENCABEZADOS, ...talles].map((header, i) => ({ header, width: anchos[i] ?? 6 }))
  // Texto, para que Excel no convierta un codigo o un talle doble (33/34) en fecha o numero.
  hoja.getColumn(1).numFmt = '@'
  hoja.getRow(1).numFmt = '@'
  const datos = (color: string, curva: string, paresCaja: number | null, cajas: number | null) => [
    '7101.201', 'SANDALIA DAMA', 'Capellada de cuero y suela de goma', 'EJEMPLO', 'PROVEEDOR', color, 'CUERO', curva, paresCaja, cajas, 95000,
  ]
  hoja.addRows([
    [...datos('NEGRO', 'A', 12, 5), 1, 2, 3, 3, 2, 1],
    [...datos('NEGRO', 'B', 8, 3), null, 2, 2, 2, 2],
    [...datos('BEIGE', '', 12, null), 'x', 'x', 'x', 'x', 'x', 'x', 'x'],
  ])
  const fila = hoja.getRow(1)
  fila.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  fila.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8A1B1A' } }
  hoja.views = [{ state: 'frozen', ySplit: 1 }]

  const url = URL.createObjectURL(
    new Blob([await libro.xlsx.writeBuffer()], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'plantilla-productos.xlsx'
  a.click()
  URL.revokeObjectURL(url)
}
