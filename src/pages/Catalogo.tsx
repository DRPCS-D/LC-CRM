import { BookOpen, ClipboardList, Package, ShoppingCart } from 'lucide-react'
import { useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Cargando } from '@/components/ui/estado'
import { SeccionConTabs } from '@/components/ui/tabla'
import { useAuth } from '@/hooks/useAuth'
import { cambiarCarrito, carritoVacio, useCarrito } from '@/lib/carrito'
import Finalizar from './catalogo/Finalizar'
import Notas from './catalogo/Notas'
import Productos from './catalogo/Productos'
import VerCarrito from './catalogo/VerCarrito'
import Vitrina from './catalogo/Vitrina'

/**
 * Catalogo y notas de pedido (010_catalogo_notas.sql). Admin y vendedor arman
 * pedidos eligiendo marca y cargando talles; el supervisor solo ve las notas.
 * Los productos los carga solo el admin. No es la seccion "Pedidos" (foto + OCR).
 */
export default function Catalogo() {
  const { usuario, rol, esAdmin } = useAuth()
  const carrito = useCarrito()
  const puedeCargar = rol === 'admin' || rol === 'vendedor'

  // El carrito guardado en este equipo es de quien lo armo: otra persona no lo hereda.
  const usuarioId = usuario?.id
  useEffect(() => {
    if (usuarioId && carrito.usuarioId !== usuarioId) cambiarCarrito(() => carritoVacio('', usuarioId))
  }, [usuarioId, carrito.usuarioId])
  if (!usuarioId || carrito.usuarioId !== usuarioId) return <Cargando />

  const tabs = puedeCargar
    ? [
        { to: '/catalogo', label: 'Catálogo', end: true, icono: BookOpen },
        { to: '/catalogo/carrito', label: carrito.lineas.length ? `Carrito (${carrito.lineas.length})` : 'Carrito', icono: ShoppingCart },
        { to: '/catalogo/notas', label: 'Pedidos', icono: ClipboardList },
        ...(esAdmin ? [{ to: '/catalogo/productos', label: 'Productos', icono: Package }] : []),
      ]
    : [{ to: '/catalogo/notas', label: 'Pedidos', icono: ClipboardList }]

  return (
    <SeccionConTabs titulo="Catálogo" tituloEnCelular={false} tabs={tabs}>
      <Routes>
        <Route index element={puedeCargar ? <Vitrina /> : <Navigate to="/catalogo/notas" replace />} />
        <Route path="carrito" element={puedeCargar ? <VerCarrito /> : <Navigate to="/catalogo/notas" replace />} />
        <Route path="finalizar" element={puedeCargar ? <Finalizar /> : <Navigate to="/catalogo/notas" replace />} />
        <Route path="notas" element={<Notas />} />
        <Route path="productos" element={esAdmin ? <Productos /> : <Navigate to="/catalogo" replace />} />
        <Route path="*" element={<Navigate to="/catalogo" replace />} />
      </Routes>
    </SeccionConTabs>
  )
}
