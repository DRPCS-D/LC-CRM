/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fotoDe } from './catalogo'
import { carritoDeNota, carritoVacio, conTarjeta, itemsDe, lineaDeProducto, lineasDeTarjeta, paresDe, problemaDeLinea, totales } from './carrito'
import type { ItemNota, Nota } from './database.types'
import { filasDePedido, generarNotaPdf, paginar } from './notaPdf'
import { conflictosDeStock, conservarStock, productosDeMatriz } from './productosExcel'
import { escribirCurva, escribirTalles, leerCurva, leerTalles } from './talles'

const item = (codigo: string, talles: number, precio = 1000): ItemNota => ({
  producto_id: null,
  codigo,
  descripcion: 'SANDALIA DAMA',
  color: 'NEGRO',
  material: 'CUERO',
  precio,
  curva: '',
  composicion: null,
  cajas: null,
  cantidades: Array.from({ length: talles }, (_, i) => ({ talle: String(20 + i), cantidad: 2 })),
})

describe('talles', () => {
  it('lee rangos, listas y talles dobles', () => {
    expect(leerTalles('34-37')).toEqual(['34', '35', '36', '37'])
    expect(leerTalles('34 al 36')).toEqual(['34', '35', '36'])
    expect(leerTalles('gg, p; M g')).toEqual(['P', 'M', 'G', 'GG'])
    expect(leerTalles('33/34, 35/36')).toEqual(['33/34', '35/36'])
  })
  it('escribe rangos', () => {
    expect(escribirTalles(['34', '35', '36', '38', '39'])).toBe('34-36, 38, 39')
  })
})

describe('curvas', () => {
  it('lee y escribe talle/cantidad', () => {
    expect(leerCurva('35/2, 34/1')).toEqual([{ talle: '34', cantidad: 1 }, { talle: '35', cantidad: 2 }])
    expect(leerCurva('33/34/2')).toEqual([{ talle: '33/34', cantidad: 2 }])
    expect(leerCurva('34 35')).toBeNull()
    expect(escribirCurva(leerCurva('34/1 35/2')!)).toBe('34/1 35/2')
  })

  const producto = { id: 'p', codigo: 'A', descripcion: 'B', marca: 'X', proveedor: '', detalle: '', color: '', material: '', curva: '', precio: 1000, talles: ['34', '35'] }

  it('cerrada: se eligen cajas y se guardan los pares multiplicados', () => {
    const l = lineaDeProducto({ ...producto, composicion: leerCurva('34/1 35/2'), pares_caja: 3, cajas: 2 })
    expect(paresDe(l)).toBe(0)
    expect(paresDe({ ...l, cajas: '2' })).toBe(6)
    expect(problemaDeLinea({ ...l, cajas: '3' })).toBe('solo quedan 2 cajas')
    expect(itemsDe([{ ...l, cajas: '2' }])[0]).toMatchObject({ cajas: 2, composicion: leerCurva('34/1 35/2'), cantidades: leerCurva('34/2 35/4') })
  })

  it('libre con total: la caja tiene que sumar justo', () => {
    const l = lineaDeProducto({ ...producto, composicion: null, pares_caja: 8, cajas: null })
    expect(problemaDeLinea({ ...l, cantidades: { 34: '3' } })).toBe('la caja tiene 3 pares y tienen que ser 8')
    const completa = { ...l, cantidades: { 34: '3', 35: '5' }, cajas: '2' }
    expect(problemaDeLinea(completa)).toBeNull()
    expect(paresDe(completa)).toBe(16)
  })
})

describe('importacion de productos', () => {
  const enc = ['Código', 'Descripción', 'Marca', 'Color', 'Material', 'Curva', 'Pares por caja', 'Cajas', 'Precio', 34, 35, '33/34']

  it('distingue curva cerrada, libre y varias curvas', () => {
    const r = productosDeMatriz([
      enc,
      ['A1', 'Bota', 'X', 'Negro', 'Cuero', 'A', 3, 5, '95.000', 1, 2],
      ['A1', 'Bota', 'X', 'Negro', 'Cuero', 'B', '', 2, 95000, 4],
      ['A1', 'Bota', 'X', 'Rojo', 'Cuero', '', 9, '', 95000, 'x', 'X', 'x'],
      ['A1', 'Bota', 'X', 'Negro', 'Cuero', 'A', 3, 5, 95000, 1, 2],
      ['A2', 'Bota', 'X', '', '', '', 12, 1, 95000, 1, 2],
      ['A3', 'Bota', 'X', '', '', '', '', '', 95000, 'x', 2],
      ['A4', 'Bota', 'X', '', '', '', '', '', 95000, 1],
    ])
    if ('error' in r) throw new Error(r.error)
    expect(r.productos.map((p) => [p.curva, p.talles.join(), p.pares_caja, p.cajas, p.composicion?.length ?? 0])).toEqual([
      ['A', '34,35', 3, 5, 2],
      ['B', '34', 4, 2, 1],
      ['', '33/34,34,35', 9, null, 0],
    ])
    expect(r.errores.map((e) => e.fila)).toEqual([5, 6, 7, 8])
  })

  it('rechaza precios distintos entre curvas del mismo producto', () => {
    const r = productosDeMatriz([
      enc,
      ['A1', 'Bota', 'X', 'Negro', 'Cuero', 'A', '', 5, 95000, 1],
      ['A1', 'Bota', 'X', 'Negro', 'Cuero', 'B', '', 5, 99000, 2],
    ])
    if ('error' in r) throw new Error(r.error)
    expect(r.productos).toHaveLength(1)
    expect(r.errores.map((e) => e.fila)).toEqual([3])
  })

  it('pide las columnas de talles', () => {
    expect(productosDeMatriz([['Codigo', 'Descripcion', 'Marca', 'Precio']])).toHaveProperty('error')
  })
})

describe('stock al reimportar', () => {
  const base = {
    codigo: 'A1', descripcion: 'x', marca: 'M', proveedor: '', detalle: '', color: 'Negro', material: '', curva: 'A', talles: ['34'], precio: 1,
    composicion: [{ talle: '34', cantidad: 2 }], pares_caja: 2,
  }
  const app = [{ ...base, id: 'p1', cajas: 18 }]

  it('avisa solo si hay cajas en pedidos y el número cambia', () => {
    const excel = [{ ...base, cajas: 20 }]
    expect(conflictosDeStock(excel, app, new Map())).toEqual([])
    expect(conflictosDeStock([{ ...base, cajas: 18 }], app, new Map([['p1', 2]]))).toEqual([])
    const c = conflictosDeStock(excel, app, new Map([['p1', 2]]))
    expect(c).toMatchObject([{ enApp: 18, enExcel: 20, enPedidos: 2 }])
    expect(conservarStock(excel, c)[0].cajas).toBe(18)
  })
})

describe('foto de cada material', () => {
  const p = { marca: 'X', codigo: 'A1', color: 'Negro', material: 'Cuero' }
  it('usa la propia y, si no hay, la de otro material del mismo color', () => {
    const fotos = new Map([['x|a1|negro|sintetico', 's.jpg']])
    expect(fotoDe(fotos, p)).toBe('s.jpg')
    expect(fotoDe(new Map([...fotos, ['x|a1|negro|cuero', 'c.jpg']]), p)).toBe('c.jpg')
    expect(fotoDe(fotos, { ...p, color: 'Rojo' })).toBeUndefined()
  })
})

describe('carrito por tarjeta', () => {
  const producto = (material: string, precio: number) => ({
    id: material, codigo: 'SD-1', descripcion: 'SANDALIA', marca: 'X', proveedor: '', detalle: '', color: 'NEGRO', material, talles: ['35', '36'], precio,
    curva: '', composicion: null, pares_caja: null, cajas: null,
  })

  it('reemplaza solo lo de esa tarjeta y quita con todo en cero', () => {
    const cuero = { ...lineaDeProducto(producto('CUERO', 100)), cantidades: { 35: '2' } }
    const sint = { ...lineaDeProducto(producto('SINT', 80)), cantidades: { 36: '3' } }
    const otra = { ...lineaDeProducto({ ...producto('CUERO', 100), id: 'b', color: 'BEIGE' }), cantidades: { 35: '1' } }
    let c = conTarjeta(carritoVacio(), 'X', cuero, [cuero])
    c = conTarjeta(c, 'X', sint, [sint])
    c = conTarjeta(c, 'X', otra, [otra])
    expect(c.lineas).toHaveLength(3)
    // Cada material es su propia tarjeta.
    expect(lineasDeTarjeta(c, { codigo: 'sd-1', color: 'negro', material: 'cuero' })).toHaveLength(1)
    expect(totales(c).pares).toBe(6)

    c = conTarjeta(c, 'X', cuero, [{ ...cuero, cantidades: { 35: '5' } }])
    expect(c.lineas.map((l) => [l.material, totales({ lineas: [l], descuento: '' }).pares])).toEqual([['SINT', 3], ['CUERO', 1], ['CUERO', 5]])
    expect(conTarjeta(c, 'X', cuero, []).lineas).toHaveLength(2)
  })

  it('el carrito de una nota guardada calcula lo mismo y vuelve a las mismas lineas', () => {
    const nota: Nota = {
      id: 'n', numero: 7, estado: 'borrador', fecha: '2026-12-01', usuario_id: 'u', cliente_id: 'c', cliente_nombre: 'Cliente', cliente_codigo: 'C1',
      marca: 'X', total_pares: 6, subtotal: 6000, descuento: 10, total: 5400, usuario: null,
      ruc: '', direccion: '', ciudad: '', entrega: '', forma_pago: '', vendedor: '', obs: '',
      items: [item('A1', 2), item('B2', 1)],
    }
    const carrito = carritoDeNota(nota, [])
    expect(totales(carrito)).toMatchObject({ pares: 6, subtotal: 6000, total: 5400 })
    expect(itemsDe(carrito.lineas)).toEqual(nota.items)
    expect(carrito.cab.cliente_id).toBe('c')
  })
})

describe('nota de pedido en PDF', () => {
  it('no parte un producto entre dos hojas', () => {
    const items = [...Array.from({ length: 22 }, (_, i) => item(`P${i}`, 3)), item('LARGO', 15)]
    const hojas = paginar(filasDePedido(items))
    expect(hojas.map((h) => h.length)).toEqual([22, 2])
  })

  it('se genera sobre el formulario original', async () => {
    const nota: Nota = {
      id: 'n', numero: 1, estado: 'enviado', fecha: '2026-12-01', usuario_id: 'u', cliente_id: 'c', cliente_nombre: 'CLIENTE DE EJEMPLO S.A.', cliente_codigo: 'C1',
      marca: 'X', total_pares: 42, subtotal: 100000, descuento: 10, total: 90000, usuario: null,
      ruc: '80000000-1', direccion: 'Avda. Ejemplo 123', ciudad: 'Ciudad del Este', entrega: '15/12/2026', forma_pago: '30/60/90 días', vendedor: 'Vendedor',
      obs: 'Observación de prueba bastante larga para ver cómo se reparte en los renglones. '.repeat(3),
      items: [item('A1', 6, 95000), item('B2', 15, 120000)],
    }
    const pdf = await generarNotaPdf(nota, readFileSync('public/nota-pedido.pdf'))
    expect(pdf.length).toBeGreaterThan(1000)
  })
})
