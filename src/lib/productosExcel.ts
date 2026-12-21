/** Importacion de productos desde Excel y plantilla. `exceljs` se carga solo al usarlo. */
import type { DatosProducto, Producto } from '@/lib/database.types'
import { normalizar, parseEntero } from './format'
import { leerTalles, ordenarTalles } from './talles'

type Columna = 'codigo' | 'descripcion' | 'marca' | 'color' | 'material' | 'talles' | 'precio'

/** Nombres aceptados para cada columna (sin tildes, minusculas, sin espacios). */
const ALIAS: Record<Columna, string[]> = {
  codigo: ['codigo', 'cod', 'referencia', 'ref'],
  descripcion: ['descripcion', 'producto', 'detalle'],
  marca: ['marca'],
  color: ['color'],
  material: ['material'],
  talles: ['talles', 'talle', 'tamano', 'tamanos', 'numeracion'],
  precio: ['precio', 'preciounitario', 'preciogs'],
}
const OBLIGATORIAS: Columna[] = ['codigo', 'descripcion', 'marca', 'talles', 'precio']
const ENCABEZADOS = ['Codigo', 'Descripcion', 'Marca', 'Color', 'Material', 'Talles', 'Precio']

export interface Lectura {
  productos: DatosProducto[]
  errores: { fila: number; motivo: string }[]
}

export const claveProducto = (p: Pick<DatosProducto, 'marca' | 'codigo' | 'color' | 'material'>) =>
  [p.marca, p.codigo, p.color, p.material].map((s) => s.trim().toLowerCase()).join('|')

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

/**
 * Convierte las celdas de la hoja en productos. Filas con la misma marca,
 * codigo, color, material y precio se juntan (sirve para archivos con una
 * fila por talle).
 */
export function productosDeMatriz(matriz: unknown[][]): Lectura | { error: string } {
  const filas = Array.from(matriz, (f) => f ?? [])
  const iEnc = filas.findIndex((f) => f.some((c) => ALIAS.codigo.includes(clave(textoDeCelda(c)))))
  if (iEnc < 0) return { error: 'No se encontró la columna "Codigo". Usá la plantilla.' }
  const enc = filas[iEnc].map((c) => clave(textoDeCelda(c)))
  const col = (c: Columna) => enc.findIndex((e) => ALIAS[c].includes(e))
  const faltan = OBLIGATORIAS.filter((c) => col(c) < 0)
  if (faltan.length) return { error: `Faltan columnas: ${faltan.join(', ')}.` }

  const productos = new Map<string, DatosProducto>()
  const errores: Lectura['errores'] = []
  filas.slice(iEnc + 1).forEach((f, i) => {
    const fila = iEnc + 2 + i
    const dato = (c: Columna) => (col(c) < 0 ? '' : textoDeCelda(f[col(c)]))
    if ((Object.keys(ALIAS) as Columna[]).every((c) => !dato(c))) return

    const celdaPrecio = col('precio') < 0 ? null : f[col('precio')]
    const precio = typeof celdaPrecio === 'number' ? Math.round(celdaPrecio) : parseEntero(dato('precio'))
    const p = {
      codigo: dato('codigo'),
      descripcion: dato('descripcion'),
      marca: dato('marca'),
      color: dato('color'),
      material: dato('material'),
      talles: leerTalles(dato('talles')),
    }
    const falta = !p.codigo
      ? 'Falta el código.'
      : !p.descripcion
        ? 'Falta la descripción.'
        : !p.marca
          ? 'Falta la marca.'
          : !p.talles.length
            ? 'Faltan los talles (o Excel los convirtió en fecha).'
            : precio === null || precio < 0
              ? 'Falta el precio o no es válido.'
              : null
    if (falta || precio === null) {
      errores.push({ fila, motivo: falta ?? 'Precio no válido.' })
      return
    }

    const k = claveProducto(p)
    const anterior = productos.get(k)
    if (!anterior) productos.set(k, { ...p, precio })
    else if (anterior.precio !== precio) {
      errores.push({ fila, motivo: 'Mismo código, color y material que otra fila pero con otro precio.' })
    } else anterior.talles = ordenarTalles([...anterior.talles, ...p.talles])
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

export async function descargarPlantilla(): Promise<void> {
  const { default: ExcelJS } = await import('exceljs')
  const libro = new ExcelJS.Workbook()
  const hoja = libro.addWorksheet('Productos')
  hoja.columns = ENCABEZADOS.map((header, i) => ({ header, width: [14, 40, 18, 14, 14, 20, 12][i] }))
  // Texto, para que Excel no convierta un talle o un codigo en fecha o numero.
  hoja.getColumn(1).numFmt = '@'
  hoja.getColumn(6).numFmt = '@'
  hoja.addRows([
    ['7101.201', 'SANDALIA DAMA', 'EJEMPLO', 'NEGRO', 'CUERO', '34-40', 95000],
    ['7101.201', 'SANDALIA DAMA', 'EJEMPLO', 'NEGRO', 'SINTETICO', '34-40', 75000],
    ['CM-550', 'REMERA CABALLERO', 'EJEMPLO', 'BLANCO', 'ALGODON', 'P, M, G, GG', 65000],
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
