import { useMemo } from 'react'
import { claveModelo } from '@/lib/catalogo'
import { urlFotoProducto } from '@/lib/catalogoDatos'
import { useImagenesProducto, useProductos } from './useDatos'

/** Productos y sus fotos (URL publica por 'marca|codigo|color|material'), cacheados en memoria. */
export function useCatalogo() {
  const prods = useProductos()
  const imgs = useImagenesProducto()
  const fotos = useMemo(
    () => new Map(imgs.data.map((i) => [claveModelo(i), urlFotoProducto(i.imagen_path)])),
    [imgs.data],
  )
  return {
    productos: prods.data,
    fotos,
    loading: prods.loading,
    error: prods.error,
    refetch: () => Promise.all([prods.refetch(), imgs.refetch()]),
  }
}
