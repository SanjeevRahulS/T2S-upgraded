import * as THREE from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'

export interface ModelStats {
  meshes: number
  vertices: number
  triangles: number
  materials: number
  textures: number
  dimensions: { x: number; y: number; z: number }
}

export interface LoadedModel {
  stats: ModelStats
  exportRoot: THREE.Object3D
}

export function computeModelStats(root: THREE.Object3D): ModelStats {
  let meshes = 0
  let vertices = 0
  let triangles = 0
  const materials = new Set<string>()
  const textures = new Set<string>()

  root.updateMatrixWorld(true)
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    meshes += 1

    const position = mesh.geometry.attributes.position
    const vertexCount = position?.count ?? 0
    vertices += vertexCount
    triangles += mesh.geometry.index ? mesh.geometry.index.count / 3 : vertexCount / 3

    const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of meshMaterials) {
      materials.add(material.uuid)
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value.uuid)
      }
    }
  })

  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3())

  return {
    meshes,
    vertices,
    triangles: Math.round(triangles),
    materials: materials.size,
    textures: textures.size,
    dimensions: { x: size.x, y: size.y, z: size.z },
  }
}

export function exportToStl(root: THREE.Object3D) {
  root.updateMatrixWorld(true)
  const data = new STLExporter().parse(root, { binary: true }) as DataView
  return new Blob([data.buffer as ArrayBuffer], { type: 'model/stl' })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`
}

export const formatNumber = (value: number) => new Intl.NumberFormat('en-US').format(value)

export function formatDuration(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}
