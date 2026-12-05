// Tablero 3D con Three.js: solo la vista del tablero.
//
// Tablero espacial con cámara orbital (arrastre para girar), iluminación
// y piezas Neo 2D (los SVG propios de `public/pieces/neo/`) de pie sobre
// el tablero, con base brillante. Nada de lógica de reglas aquí: la
// legalidad la decide el core. El componente pide `legal_moves` al core
// para el FEN actual y solo permite esas jugadas; una jugada fuera de la
// lista nunca se emite. `chess.js` se usa SOLO como traductor
// SAN→casillas, igual que en Board2D.
//
// Interacción: clic en una pieza propia la selecciona (se marcan sus
// destinos legales), clic en un destino emite la jugada. El arrastre
// gira la cámara (OrbitControls); un clic es un pulsar sin desplazar
// el puntero.
//
// Sin WebGL, el componente cae a Board2D con un aviso visible. Solo usa
// funciones WebGL1-compatibles (materiales estándar, sin compute ni
// render targets múltiples), seguro para WKWebView.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Chess } from 'chess.js'
import { legalMoves } from '../api/tauri'
import Board2D, { piecesFromFen } from './Board2D'
import type { BoardOrientation } from './Board2D'
import {
  webglDisponible,
  prefiereMovimientoReducido,
  suscribirMovimientoReducido,
} from './webgl'
import './Board3D.css'

export type Board3DProps = {
  fen: string
  onMove: (san: string) => void
  orientation?: BoardOrientation
  gameId?: string
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const COLOR_CLARO = 0xf0d9b5
const COLOR_OSCURO = 0xb58863
const COLOR_SELECCION = 0xff7a00

// Color de una casilla por sus índices (file 0 = a … 7 = h,
// rank 0 = fila 1 … 7 = fila 8): en un tablero real a1 es oscura
// y h1 es clara.
export function esCasillaClara(file: number, rank: number): boolean {
  return (file + rank) % 2 !== 0
}

// Libera la geometría y el material (o materiales) de un objeto y de
// todos sus descendientes. Las texturas compartidas no se tocan:
// `material.dispose()` no libera texturas, así que las 12 texturas
// Neo, que se reutilizan entre piezas, siguen vivas.
export function disponerObjeto(objeto: THREE.Object3D): void {
  objeto.traverse((hijo: THREE.Object3D) => {
    const malla = hijo as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.Material | THREE.Material[]
    >
    if (!malla.isMesh) return
    malla.geometry.dispose()
    const material = malla.material
    if (Array.isArray(material)) {
      material.forEach((m) => m.dispose())
    } else {
      material.dispose()
    }
  })
}

// Centro de una casilla en el mundo: tablero de 8x8 centrado en el
// origen, casilla de lado 1; la fila 1 queda del lado de la cámara
// (blancas abajo, z positiva).
function centroCasilla(casilla: string): { x: number; z: number } {
  const file = FILES.indexOf(casilla[0])
  const rank = Number(casilla[1])
  return { x: file - 3.5, z: 4.5 - rank }
}

function casillaDesdePunto(x: number, z: number): string | null {
  const file = Math.floor(x + 4)
  const rank = 8 - Math.floor(z + 4)
  if (file < 0 || file > 7 || rank < 1 || rank > 8) return null
  return `${FILES[file]}${rank}`
}

function orderedSquares(orientation: BoardOrientation): string[] {
  const files =
    orientation === 'white' ? FILES : [...FILES].reverse()
  const ranks =
    orientation === 'white'
      ? ['8', '7', '6', '5', '4', '3', '2', '1']
      : ['1', '2', '3', '4', '5', '6', '7', '8']
  return ranks.flatMap((rank) => files.map((file) => `${file}${rank}`))
}

// Traduce la lista SAN del core a origen-destino→SAN. Solo entran las
// SAN que el core listó; el resto se descarta.
function traducirLegales(
  fen: string,
  sans: string[],
): Map<string, string> {
  const sanByMove = new Map<string, string>()
  try {
    const game = new Chess(fen)
    for (const move of game.moves({ verbose: true })) {
      if (!sans.includes(move.san)) continue
      const key = `${move.from}-${move.to}`
      // Promoción: varias SAN comparten origen-destino; quedarse con dama.
      if (sanByMove.has(key) && move.promotion !== 'q') continue
      sanByMove.set(key, move.san)
    }
  } catch {
    // FEN inválido: sin jugadas, el tablero no deja mover.
  }
  return sanByMove
}

// Los SVG Neo no traen width/height: rasterizarlos tal cual daría una
// imagen 300x150 con la pieza encogida en el centro. Se les fijan
// dimensiones explícitas y se dibujan en un canvas 256x256 para una
// textura cuadrada determinista en cualquier navegador.
async function cargarTexturaPieza(
  codigo: string,
): Promise<THREE.CanvasTexture> {
  const respuesta = await fetch(`/pieces/neo/${codigo}.svg`)
  if (!respuesta.ok) {
    throw new Error(`no se pudo cargar la pieza ${codigo}`)
  }
  const svg = (await respuesta.text()).replace(
    '<svg ',
    '<svg width="256" height="256" ',
  )
  const url = URL.createObjectURL(
    new Blob([svg], { type: 'image/svg+xml' }),
  )
  try {
    const imagen = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () =>
        reject(new Error(`no se pudo rasterizar la pieza ${codigo}`))
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 256
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('sin contexto 2d para la pieza')
    ctx.drawImage(imagen, 0, 0, 256, 256)
    const textura = new THREE.CanvasTexture(canvas)
    textura.colorSpace = THREE.SRGBColorSpace
    textura.anisotropy = 4
    return textura
  } finally {
    URL.revokeObjectURL(url)
  }
}

type Escena = {
  renderer: THREE.WebGLRenderer
  camara: THREE.PerspectiveCamera
  controles: OrbitControls
  grupoPiezas: THREE.Group
  grupoResaltos: THREE.Group
  planoTablero: THREE.Mesh
  planosPieza: THREE.Mesh[]
  animacion: number
}

export default function Board3D({
  fen,
  onMove,
  orientation = 'white',
  gameId,
}: Board3DProps): JSX.Element {
  const contenedorRef = useRef<HTMLDivElement>(null)
  const lienzoRef = useRef<HTMLCanvasElement>(null)
  const celdasRef = useRef(new Map<string, HTMLDivElement>())
  const escenaRef = useRef<Escena | null>(null)
  const texturasRef = useRef(new Map<string, THREE.CanvasTexture>())
  const fenRef = useRef(fen)
  const onMoveRef = useRef(onMove)
  const legalesRef = useRef(new Map<string, string>())
  const [sinWebGL, setSinWebGL] = useState(false)
  const [texturasListas, setTexturasListas] = useState(false)
  const [texturasFallidas, setTexturasFallidas] = useState(false)
  const [seleccion, setSeleccion] = useState<string | null>(null)
  const [legales, setLegales] = useState(new Map<string, string>())
  // Número de serie de los intentos de carga: un intento viejo en
  // vuelo (p. ej. tras un Reintentar) no pisa el resultado del nuevo.
  const intentoCargaRef = useRef(0)

  useEffect(() => {
    onMoveRef.current = onMove
  })
  useEffect(() => {
    legalesRef.current = legales
  }, [legales])

  const pieces = useMemo(() => piecesFromFen(fen), [fen])
  const squares = useMemo(() => orderedSquares(orientation), [orientation])
  const turno = fen.split(' ')[1] === 'b' ? 'b' : 'w'

  // Proyecta el centro de cada casilla a coordenadas de pantalla y mueve
  // la celda de testeo (`data-square`) a ese punto. La celda no recibe
  // eventos: el clic cae sobre el canvas, y el raycast del tablero
  // resuelve la misma casilla porque la celda está sobre su centro.
  const actualizarProyeccion = (): void => {
    const escena = escenaRef.current
    const contenedor = contenedorRef.current
    if (!escena || !contenedor) return
    const ancho = contenedor.clientWidth
    const alto = contenedor.clientHeight
    if (ancho === 0 || alto === 0) return
    const vector = new THREE.Vector3()
    for (const casilla of squares) {
      const celda = celdasRef.current.get(casilla)
      if (!celda) continue
      const { x, z } = centroCasilla(casilla)
      vector.set(x, 0.12, z).project(escena.camara)
      celda.style.left = `${((vector.x * 0.5 + 0.5) * ancho).toFixed(1)}px`
      celda.style.top = `${((-vector.y * 0.5 + 0.5) * alto).toFixed(1)}px`
    }
  }

  const seleccionRef = useRef<string | null>(null)
  const turnoRef = useRef(turno)
  useEffect(() => {
    seleccionRef.current = seleccion
  }, [seleccion])
  useEffect(() => {
    turnoRef.current = turno
  }, [turno])
  useEffect(() => {
    fenRef.current = fen
  }, [fen])

  // Monta la escena una sola vez: renderizador, cámara orbital, luces y
  // tablero. Si no hay WebGL o la creación falla, cae a 2D con aviso.
  useEffect(() => {
    const contenedor = contenedorRef.current
    const lienzo = lienzoRef.current
    if (!contenedor || !lienzo || !webglDisponible()) {
      if (!webglDisponible()) setSinWebGL(true)
      return
    }
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true })
    } catch {
      setSinWebGL(true)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))

    const camara = new THREE.PerspectiveCamera(45, 1, 0.1, 100)
    const lado = orientation === 'white' ? 1 : -1
    camara.position.set(0, 8.5, 10.5 * lado)

    const escena = new THREE.Scene()
    escena.background = new THREE.Color(0x050914)

    const controles = new OrbitControls(camara, lienzo)
    controles.target.set(0, 0, 0)
    // Sin inercia si el usuario prefiere movimiento reducido: la
    // cámara se detiene al soltar, sin deslizamiento.
    controles.enableDamping = !prefiereMovimientoReducido()
    // El ajuste del SO se observa en vivo: si cambia a mitad de
    // sesión, la inercia se apaga o se enciende sin recargar.
    const dejarDeObservar = suscribirMovimientoReducido((reducido) => {
      controles.enableDamping = !reducido
    })
    controles.enablePan = false
    controles.minDistance = 6
    controles.maxDistance = 20
    controles.minPolarAngle = 0.2
    controles.maxPolarAngle = 1.35
    controles.addEventListener('end', actualizarProyeccion)

    escena.add(new THREE.HemisphereLight(0xffffff, 0x1a2440, 0.9))
    const sol = new THREE.DirectionalLight(0xffffff, 1.6)
    sol.position.set(5, 10, 7)
    escena.add(sol)
    const brillo = new THREE.PointLight(0xffd9a0, 12, 20)
    brillo.position.set(-4, 3, -4)
    escena.add(brillo)

    // Marco del tablero.
    const marco = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 0.2, 9.6),
      new THREE.MeshStandardMaterial({
        color: 0x111a33,
        roughness: 0.35,
        metalness: 0.1,
      }),
    )
    marco.position.y = -0.22
    escena.add(marco)

    // Casillas.
    for (let file = 0; file < 8; file++) {
      for (let rank = 0; rank < 8; rank++) {
        const claro = esCasillaClara(file, rank)
        const casilla = new THREE.Mesh(
          new THREE.BoxGeometry(1, 0.24, 1),
          new THREE.MeshStandardMaterial({
            color: claro ? COLOR_CLARO : COLOR_OSCURO,
            roughness: 0.5,
            metalness: 0.05,
          }),
        )
        casilla.position.set(file - 3.5, 0, 3.5 - rank)
        escena.add(casilla)
      }
    }

    // Plano invisible para el raycast de clics.
    const planoTablero = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    )
    planoTablero.rotation.x = -Math.PI / 2
    planoTablero.position.y = 0.12
    escena.add(planoTablero)

    const grupoPiezas = new THREE.Group()
    const grupoResaltos = new THREE.Group()
    escena.add(grupoPiezas)
    escena.add(grupoResaltos)

    const redimensionar = (): void => {
      const ancho = contenedor.clientWidth
      const alto = contenedor.clientHeight
      if (ancho === 0 || alto === 0) return
      camara.aspect = ancho / alto
      camara.updateProjectionMatrix()
      renderer.setSize(ancho, alto, false)
      actualizarProyeccion()
    }
    redimensionar()
    const observador = new ResizeObserver(redimensionar)
    observador.observe(contenedor)

    // Clic (pulsar sin arrastrar) sobre una casilla; el arrastre gira
    // la cámara y no mueve piezas.
    const raycaster = new THREE.Raycaster()
    const puntero = new THREE.Vector2()
    let inicio: { x: number; y: number } | null = null
    const alPulsar = (evento: PointerEvent): void => {
      inicio = { x: evento.clientX, y: evento.clientY }
    }
    const alSoltar = (evento: PointerEvent): void => {
      if (!inicio) return
      const dx = evento.clientX - inicio.x
      const dy = evento.clientY - inicio.y
      inicio = null
      if (Math.hypot(dx, dy) > 6) return
      const rect = lienzo.getBoundingClientRect()
      puntero.set(
        ((evento.clientX - rect.left) / rect.width) * 2 - 1,
        -((evento.clientY - rect.top) / rect.height) * 2 + 1,
      )
      raycaster.setFromCamera(puntero, camara)
      const choque = raycaster.intersectObject(planoTablero)[0]
      if (!choque) return
      const casilla = casillaDesdePunto(choque.point.x, choque.point.z)
      if (!casilla) return
      const sel = seleccionRef.current
      if (sel) {
        const san = legalesRef.current.get(`${sel}-${casilla}`)
        if (san) {
          setSeleccion(null)
          onMoveRef.current(san)
          return
        }
        // Clic en otra pieza propia: pasa a ser la selección nueva
        // en vez de deseleccionar (antes se perdía la selección).
        const piezaSel = piecesFromFen(fenRef.current).get(casilla)
        if (piezaSel && piezaSel[0] === turnoRef.current) {
          setSeleccion(casilla)
          return
        }
        setSeleccion(null)
        return
      }
      const pieza = piecesFromFen(fenRef.current).get(casilla)
      if (pieza && pieza[0] === turnoRef.current) setSeleccion(casilla)
    }
    // Las refs de arriba se leen aquí con el valor actual.
    lienzo.addEventListener('pointerdown', alPulsar)
    lienzo.addEventListener('pointerup', alSoltar)

    const escenaActual: Escena = {
      renderer,
      camara,
      controles,
      grupoPiezas,
      grupoResaltos,
      planoTablero,
      planosPieza: [],
      animacion: 0,
    }
    escenaRef.current = escenaActual

    // Bucle: controles con amortiguación, piezas de cara a la cámara y
    // render. Se guarda el id para cancelarlo al desmontar.
    const bucle = (): void => {
      escenaActual.animacion = requestAnimationFrame(bucle)
      controles.update()
      for (const plano of escenaActual.planosPieza) {
        plano.rotation.y = Math.atan2(
          camara.position.x - plano.position.x,
          camara.position.z - plano.position.z,
        )
      }
      renderer.render(escena, camara)
    }
    bucle()
    actualizarProyeccion()

    return () => {
      dejarDeObservar()
      cancelAnimationFrame(escenaActual.animacion)
      observador.disconnect()
      controles.removeEventListener('end', actualizarProyeccion)
      lienzo.removeEventListener('pointerdown', alPulsar)
      lienzo.removeEventListener('pointerup', alSoltar)
      controles.dispose()
      disponerObjeto(escena)
      // Las 12 texturas Neo nunca se disponían al desmontar:
      // `disponerObjeto` no toca texturas a propósito (son
      // compartidas entre piezas), así que se liberan aquí, donde ya
      // no se reutilizan.
      for (const textura of texturasRef.current.values()) {
        textura.dispose()
      }
      texturasRef.current.clear()
      renderer.dispose()
      escenaRef.current = null
    }
    // Solo al montar: la cámara y la escena no se recrean.
  }, [])

  // La orientación solo se leía al montar: al cambiar de color (o de
  // lado) la cámara se quedaba del lado anterior. La escena no se
  // recrea: solo se mueve la cámara al otro lado.
  useEffect(() => {
    const escena = escenaRef.current
    if (!escena) return
    const lado = orientation === 'white' ? 1 : -1
    escena.camara.position.set(0, 8.5, 10.5 * lado)
    escena.controles.update()
    actualizarProyeccion()
  }, [orientation])

  // Carga las 12 texturas Neo una sola vez (o de nuevo al reintentar
  // tras un fallo): sin ellas no hay piezas que mostrar y el tablero
  // queda vacío, así que el fallo se avisa en la vista con Reintentar
  // (M-3). Antes el `.catch` tragaba el fallo y el comentario
  // afirmaba que el aviso lo daba GameView, que nunca lo dio.
  const cargarTexturas = useCallback((): void => {
    const intento = ++intentoCargaRef.current
    setTexturasFallidas(false)
    const codigos = [
      'wP', 'wN', 'wB', 'wR', 'wQ', 'wK',
      'bP', 'bN', 'bB', 'bR', 'bQ', 'bK',
    ]
    Promise.all(
      codigos.map(async (codigo) => {
        const textura = await cargarTexturaPieza(codigo)
        return [codigo, textura] as const
      }),
    )
      .then((pares) => {
        if (intento !== intentoCargaRef.current) return
        for (const [codigo, textura] of pares) {
          texturasRef.current.set(codigo, textura)
        }
        setTexturasListas(true)
      })
      .catch(() => {
        if (intento !== intentoCargaRef.current) return
        setTexturasFallidas(true)
      })
  }, [])

  useEffect(() => {
    cargarTexturas()
  }, [cargarTexturas])

  // Pide las jugadas legales al core para el FEN actual (siempre con el
  // FEN actual, nunca uno viejo). Sin sesión o sin respuesta, no hay
  // jugadas: el tablero muestra la posición pero no deja mover.
  useEffect(() => {
    if (!gameId) {
      setLegales(new Map())
      return
    }
    let viva = true
    legalMoves(gameId, fen)
      .then((sans) => {
        if (viva) setLegales(traducirLegales(fen, sans))
      })
      .catch(() => {
        if (viva) setLegales(new Map())
      })
    return () => {
      viva = false
    }
  }, [fen, gameId])

  // Reconstruye las piezas (plano vertical con la textura Neo + base
  // dorada brillante) cada vez que cambia el FEN o llegan las texturas.
  useEffect(() => {
    const escena = escenaRef.current
    if (!escena || !texturasListas) return
    const grupo = escena.grupoPiezas
    while (grupo.children.length > 0) {
      const hijo = grupo.children[0]
      grupo.remove(hijo)
      disponerObjeto(hijo)
    }
    escena.planosPieza = []
    for (const [casilla, codigo] of pieces) {
      const textura = texturasRef.current.get(codigo)
      if (!textura) continue
      const { x, z } = centroCasilla(casilla)
      const pieza = new THREE.Group()
      pieza.position.set(x, 0.12, z)
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.34, 0.07, 24),
        new THREE.MeshStandardMaterial({
          color: 0xc9a227,
          metalness: 0.9,
          roughness: 0.25,
        }),
      )
      base.position.y = 0.035
      pieza.add(base)
      const plano = new THREE.Mesh(
        new THREE.PlaneGeometry(0.92, 0.92),
        new THREE.MeshStandardMaterial({
          map: textura,
          transparent: true,
          side: THREE.DoubleSide,
          roughness: 0.35,
          metalness: 0.05,
          alphaTest: 0.05,
        }),
      )
      plano.position.y = 0.53
      pieza.add(plano)
      escena.planosPieza.push(plano)
      grupo.add(pieza)
    }
    actualizarProyeccion()
  }, [pieces, texturasListas])

  // Resalta la casilla seleccionada y sus destinos legales.
  useEffect(() => {
    const escena = escenaRef.current
    if (!escena) return
    const grupo = escena.grupoResaltos
    while (grupo.children.length > 0) {
      const hijo = grupo.children[0]
      grupo.remove(hijo)
      disponerObjeto(hijo)
    }
    if (!seleccion) return
    const { x, z } = centroCasilla(seleccion)
    const marca = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 0.26, 1.02),
      new THREE.MeshBasicMaterial({
        color: COLOR_SELECCION,
        transparent: true,
        opacity: 0.45,
      }),
    )
    marca.position.set(x, 0.13, z)
    grupo.add(marca)
    for (const [clave] of legales) {
      const [origen, destino] = clave.split('-')
      if (origen !== seleccion || !destino) continue
      const centro = centroCasilla(destino)
      const punto = new THREE.Mesh(
        new THREE.CircleGeometry(0.16, 24),
        new THREE.MeshBasicMaterial({
          color: COLOR_SELECCION,
          transparent: true,
          opacity: 0.8,
        }),
      )
      punto.rotation.x = -Math.PI / 2
      punto.position.set(centro.x, 0.14, centro.z)
      grupo.add(punto)
    }
  }, [seleccion, legales])

  if (sinWebGL) {
    return (
      <div>
        <p className="aviso-webgl" role="status">
          Sin WebGL, el tablero se muestra en 2D.
        </p>
        <Board2D fen={fen} onMove={onMove} orientation={orientation} gameId={gameId} />
      </div>
    )
  }

  return (
    <div
      className="board3d"
      data-board="3d"
      data-legales={legales.size}
      ref={contenedorRef}
    >
      {texturasFallidas ? (
        <p className="aviso-webgl" role="alert">
          No se pudieron cargar las piezas 3D.{' '}
          <button type="button" onClick={cargarTexturas}>
            Reintentar
          </button>
        </p>
      ) : null}
      <canvas ref={lienzoRef} className="board3d-lienzo" />
      <div className="board3d-cuadricula" aria-hidden="true">
        {squares.map((square) => {
          const piece = pieces.get(square)
          return (
            <div
              key={square}
              ref={(el) => {
                if (el) celdasRef.current.set(square, el)
                else celdasRef.current.delete(square)
              }}
              className="board3d-celda"
              data-square={square}
            >
              {piece ? <span data-piece={piece} /> : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}
