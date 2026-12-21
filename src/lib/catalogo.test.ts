/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { carritoDeNota, carritoVacio, conTarjeta, itemsDe, lineaDeProducto, lineasDeTarjeta, totales } from './carrito'
import type { ItemNota, Nota } from './database.types'
import { filasDePedido, generarNotaPdf, paginar } from './notaPdf'
import { productosDeMatriz } from './productosExcel'
import { escribirTalles, leerTalles } from './talles'

const item = (codigo: string, talles: number, precio = 1000): ItemNota => ({
  producto_id: null,
  codigo,
  descripcion: 'SANDALIA DAMA',
  color: 'NEGRO',
  material: 'CUERO',
  precio,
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

describe('importacion de productos', () => {
  it('junta filas por talle y separa por material', () => {
    const r = productosDeMatriz([
      ['Código', 'Descripción', 'Marca', 'Color', 'Material', 'Tamaño', 'Precio'],
      ['A1', 'Bota', 'X', 'Negro', 'Cuero', 34, '95.000'],
      ['A1', 'Bota', 'X', 'Negro', 'Cuero', 35, 95000],
      ['A1', 'Bota', 'X', 'Negro', 'Sintético', '34-35', 75000],
      ['A1', 'Bota', 'X', 'Negro', 'Cuero', 36, 99000],
      ['', 'sin codigo', 'X', '', '', '1', 1],
    ])
    if ('error' in r) throw new Error(r.error)
    expect(r.productos.map((p) => [p.material, p.talles, p.precio])).toEqual([
      ['Cuero', ['34', '35'], 95000],
      ['Sintético', ['34', '35'], 75000],
    ])
    expect(r.errores.map((e) => e.fila)).toEqual([5, 6])
  })
})

describe('carrito por tarjeta', () => {
  const producto = (material: string, precio: number) => ({
    id: material, codigo: 'SD-1', descripcion: 'SANDALIA', marca: 'X', color: 'NEGRO', material, talles: ['35', '36'], precio,
  })

  it('reemplaza solo lo de esa tarjeta y quita con todo en cero', () => {
    const cuero = { ...lineaDeProducto(producto('CUERO', 100)), cantidades: { 35: '2' } }
    const sint = { ...lineaDeProducto(producto('SINT', 80)), cantidades: { 36: '3' } }
    const otra = { ...lineaDeProducto({ ...producto('CUERO', 100), id: 'b', color: 'BEIGE' }), cantidades: { 35: '1' } }
    let c = conTarjeta(carritoVacio(), 'X', 'SD-1', 'NEGRO', [cuero, sint])
    c = conTarjeta(c, 'X', 'sd-1', 'beige', [otra])
    expect(c.lineas).toHaveLength(3)
    expect(lineasDeTarjeta(c, 'SD-1', 'negro')).toHaveLength(2)
    expect(totales(c).pares).toBe(6)

    c = conTarjeta(c, 'X', 'SD-1', 'NEGRO', [{ ...cuero, cantidades: { 35: '5' } }])
    expect(c.lineas.map((l) => [l.material, totales({ lineas: [l], descuento: '' }).pares])).toEqual([['CUERO', 1], ['CUERO', 5]])
    expect(conTarjeta(c, 'X', 'SD-1', 'NEGRO', []).lineas).toHaveLength(1)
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
