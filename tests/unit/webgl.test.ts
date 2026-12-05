import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  prefiereMovimientoReducido,
  suscribirMovimientoReducido,
} from '../../src/ui/webgl'

type OyenteCambio = (evento: { matches: boolean }) => void

// `MediaQueryList` falsa: guarda los oyentes y deja disparar cambios.
function crearConsulta(matchesInicial: boolean) {
  const oyentes = new Set<OyenteCambio>()
  return {
    matches: matchesInicial,
    addEventListener: vi.fn((_tipo: string, oyente: OyenteCambio) => {
      oyentes.add(oyente)
    }),
    removeEventListener: vi.fn((_tipo: string, oyente: OyenteCambio) => {
      oyentes.delete(oyente)
    }),
    emitir: (matches: boolean) => {
      for (const oyente of oyentes) oyente({ matches })
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('prefiereMovimientoReducido', () => {
  it('lee el valor actual de la consulta', () => {
    vi.stubGlobal('window', {
      matchMedia: vi.fn(() => crearConsulta(true)),
    })
    expect(prefiereMovimientoReducido()).toBe(true)
  })

  it('sin matchMedia devuelve false', () => {
    vi.stubGlobal('window', {
      matchMedia: () => {
        throw new Error('sin matchMedia')
      },
    })
    expect(prefiereMovimientoReducido()).toBe(false)
  })
})

describe('suscribirMovimientoReducido', () => {
  it('avisa cada cambio del ajuste del SO', () => {
    const consulta = crearConsulta(false)
    vi.stubGlobal('window', { matchMedia: vi.fn(() => consulta) })
    const alCambiar = vi.fn()
    suscribirMovimientoReducido(alCambiar)
    expect(consulta.addEventListener).toHaveBeenCalledWith(
      'change',
      expect.any(Function),
    )
    consulta.emitir(true)
    expect(alCambiar).toHaveBeenCalledTimes(1)
    expect(alCambiar).toHaveBeenCalledWith(true)
    consulta.emitir(false)
    expect(alCambiar).toHaveBeenCalledWith(false)
  })

  it('dejar de observar quita el oyente', () => {
    const consulta = crearConsulta(false)
    vi.stubGlobal('window', { matchMedia: vi.fn(() => consulta) })
    const alCambiar = vi.fn()
    const dejarDeObservar = suscribirMovimientoReducido(alCambiar)
    dejarDeObservar()
    expect(consulta.removeEventListener).toHaveBeenCalledWith(
      'change',
      expect.any(Function),
    )
    consulta.emitir(true)
    expect(alCambiar).not.toHaveBeenCalled()
  })

  it('sin matchMedia devuelve una cancelación que no hace nada', () => {
    vi.stubGlobal('window', {
      matchMedia: () => {
        throw new Error('sin matchMedia')
      },
    })
    const alCambiar = vi.fn()
    const dejarDeObservar = suscribirMovimientoReducido(alCambiar)
    expect(() => dejarDeObservar()).not.toThrow()
    expect(alCambiar).not.toHaveBeenCalled()
  })
})
