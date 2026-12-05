// Detección de WebGL (WebGL2 o WebGL1): crear el contexto es la única
// forma fiable de saber si el navegador lo ofrece. Vive en su propio
// módulo (sin Three.js) para que App pueda importarlo sin arrastrar
// el bundle 3D al chunk inicial.
export function webglDisponible(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(
      canvas.getContext('webgl2') ?? canvas.getContext('webgl'),
    )
  } catch {
    return false
  }
}

// La consulta `prefers-reduced-motion` del SO, si el navegador la
// ofrece. Un solo sitio para la cadena y el `try/catch`: sin
// `matchMedia` no hay ajuste que leer ni que observar.
function consultaMovimientoReducido(): MediaQueryList | null {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)')
  } catch {
    return null
  }
}

// El usuario prefiere movimiento reducido (`prefers-reduced-motion`):
// los tableros apagan sus animaciones (movimiento de piezas en 2D,
// inercia de la cámara en 3D). Lectura puntual al montar; para seguir
// el ajuste en vivo sin recargar, `suscribirMovimientoReducido()`.
export function prefiereMovimientoReducido(): boolean {
  return consultaMovimientoReducido()?.matches ?? false
}

// Observa en vivo el ajuste de movimiento reducido del SO: avisa cada
// vez que cambia, para que los tableros reaccionen sin recargar.
// Devuelve la función para dejar de observar. Sin `matchMedia`, no se
// observa nada (y la lectura puntual ya devuelve `false`).
export function suscribirMovimientoReducido(
  alCambiar: (reducido: boolean) => void,
): () => void {
  const consulta = consultaMovimientoReducido()
  if (!consulta) return () => undefined
  const oyente = (evento: MediaQueryListEvent): void => {
    alCambiar(evento.matches)
  }
  consulta.addEventListener('change', oyente)
  return () => consulta.removeEventListener('change', oyente)
}
