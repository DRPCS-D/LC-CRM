/** Orden de los talles con letras, como en el formulario impreso. */
const LETRAS = ['TU', 'XP', 'PP', 'P', 'M', 'G', 'GG', 'GGG']
const MAX_RANGO = 40

function compararTalles(a: string, b: string): number {
  const na = parseFloat(a)
  const nb = parseFloat(b)
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb || a.localeCompare(b)
  if (!Number.isNaN(na)) return -1
  if (!Number.isNaN(nb)) return 1
  const la = LETRAS.indexOf(a)
  const lb = LETRAS.indexOf(b)
  return (la < 0 ? 99 : la) - (lb < 0 ? 99 : lb) || a.localeCompare(b)
}

export const ordenarTalles = (talles: Iterable<string>) => [...new Set(talles)].sort(compararTalles)

/**
 * '34-40' → 34..40 · 'P, M, G' → P, M, G · '33/34; 35/36' se respetan como
 * talles dobles. Separadores: coma, punto y coma o espacio.
 */
export function leerTalles(texto: string): string[] {
  const salida: string[] = []
  const limpio = texto.toUpperCase().replace(/(\d)\s*(?:-|–| AL? )\s*(\d)/g, '$1-$2')
  for (const parte of limpio.split(/[,;\s]+/).filter(Boolean)) {
    const rango = /^(\d{1,3})-(\d{1,3})$/.exec(parte)
    const desde = Number(rango?.[1])
    const hasta = Number(rango?.[2])
    if (rango && hasta >= desde && hasta - desde < MAX_RANGO) {
      for (let t = desde; t <= hasta; t++) salida.push(String(t))
    } else {
      salida.push(parte)
    }
  }
  return ordenarTalles(salida)
}

/** '34/1 35/2' (talle/cantidad). La cantidad va despues de la ULTIMA barra: '33/34/2'. */
export const escribirCurva = (curva: { talle: string; cantidad: number }[]) =>
  curva.map((c) => `${c.talle}/${c.cantidad}`).join(' ')

export function leerCurva(texto: string): { talle: string; cantidad: number }[] | null {
  const salida = new Map<string, number>()
  for (const parte of texto.toUpperCase().split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(.+)\/(\d{1,4})$/.exec(parte)
    if (!m) return null
    if (Number(m[2]) > 0) salida.set(m[1], Number(m[2]))
  }
  return ordenarTalles(salida.keys()).map((talle) => ({ talle, cantidad: salida.get(talle)! }))
}

/** Texto corto para listas y para volver a editar: [34,35,36,38] → '34-36, 38'. */
export function escribirTalles(talles: string[]): string {
  const grupos: string[] = []
  for (let i = 0; i < talles.length; ) {
    let j = i
    while (/^\d+$/.test(talles[j]) && talles[j + 1] === String(Number(talles[j]) + 1)) j++
    if (j - i >= 2) grupos.push(`${talles[i]}-${talles[j]}`)
    else grupos.push(...talles.slice(i, j + 1))
    i = j + 1
  }
  return grupos.join(', ')
}
