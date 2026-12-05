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

// El usuario prefiere movimiento reducido (`prefers-reduced-motion`):
// los tableros apagan sus animaciones (movimiento de piezas en 2D,
// inercia de la cámara en 3D). Se lee al montar, igual que
// `webglDisponible()`.
export function prefiereMovimientoReducido(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}
