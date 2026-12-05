import * as THREE from 'three'
import { describe, it, expect, vi } from 'vitest'
import { esCasillaClara, disponerObjeto } from '../../src/ui/Board3D'

describe('color de casilla 3D', () => {
  it('a1 es oscura y h1 es clara', () => {
    expect(esCasillaClara(0, 0)).toBe(false) // a1
    expect(esCasillaClara(7, 0)).toBe(true) // h1
  })

  it('a8 es clara y h8 es oscura', () => {
    expect(esCasillaClara(0, 7)).toBe(true) // a8
    expect(esCasillaClara(7, 7)).toBe(false) // h8
  })

  it('e4 es clara y e5 es oscura', () => {
    expect(esCasillaClara(4, 3)).toBe(true) // e4
    expect(esCasillaClara(4, 4)).toBe(false) // e5
  })
})

describe('disponerObjeto', () => {
  it('dispone geometría y material de la malla y de sus descendientes', () => {
    const grupo = new THREE.Group()
    const geometria = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    grupo.add(new THREE.Mesh(geometria, material))
    const espiaGeometria = vi.spyOn(geometria, 'dispose')
    const espiaMaterial = vi.spyOn(material, 'dispose')
    disponerObjeto(grupo)
    expect(espiaGeometria).toHaveBeenCalledTimes(1)
    expect(espiaMaterial).toHaveBeenCalledTimes(1)
  })

  it('dispone todos los materiales cuando la malla usa un array', () => {
    const geometria = new THREE.BoxGeometry(1, 1, 1)
    const materiales = [
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial(),
    ]
    const malla = new THREE.Mesh(geometria, materiales)
    const espias = materiales.map((m) => vi.spyOn(m, 'dispose'))
    disponerObjeto(malla)
    for (const espia of espias) {
      expect(espia).toHaveBeenCalledTimes(1)
    }
  })
})
