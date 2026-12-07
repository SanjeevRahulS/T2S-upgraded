'use client'

import { Suspense, useEffect, useImperativeHandle, useMemo, useRef, type ComponentRef, type Ref } from 'react'
import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { ContactShadows, Environment, Html, Lightformer, OrbitControls, useGLTF, useProgress } from '@react-three/drei'
import { computeModelStats, type LoadedModel } from '@/lib/model-utils'
import { ModelErrorBoundary } from './model-error-boundary'

export interface ViewerController {
  zoomIn: () => void
  zoomOut: () => void
  reset: () => void
}

interface ModelCanvasProps {
  url: string
  autoRotate: boolean
  wireframe: boolean
  interactive?: boolean
  controllerRef?: Ref<ViewerController>
  onLoaded?: (model: LoadedModel) => void
  onError?: (error: Error) => void
}

const TARGET_SIZE = 2.2

function Model({
  url,
  wireframe,
  onLoaded,
}: Pick<ModelCanvasProps, 'url' | 'wireframe' | 'onLoaded'>) {
  const gltf = useGLTF(url)

  const prepared = useMemo(() => {
    const scene = gltf.scene.clone(true)
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = true
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map((material) => material.clone())
        : mesh.material.clone()
    })

    const exportRoot = gltf.scene.clone(true)
    const stats = computeModelStats(exportRoot)

    const box = new THREE.Box3().setFromObject(scene)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const scale = TARGET_SIZE / (Math.max(size.x, size.y, size.z) || 1)

    return { scene, exportRoot, stats, scale, offset: center.multiplyScalar(-1) }
  }, [gltf])

  useEffect(() => {
    onLoaded?.({ stats: prepared.stats, exportRoot: prepared.exportRoot })
  }, [prepared, onLoaded])

  useEffect(() => {
    prepared.scene.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const material of materials) {
        if ('wireframe' in material) (material as THREE.MeshStandardMaterial).wireframe = wireframe
      }
    })
  }, [prepared, wireframe])

  return (
    <group scale={prepared.scale}>
      <primitive object={prepared.scene} position={prepared.offset} />
    </group>
  )
}

function Controls({
  autoRotate,
  interactive,
  controllerRef,
}: Pick<ModelCanvasProps, 'autoRotate' | 'interactive' | 'controllerRef'>) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  const camera = useThree((state) => state.camera)

  useImperativeHandle(controllerRef, () => {
    const dolly = (factor: number) => {
      const current = controls.current
      if (!current) return
      const offset = camera.position.clone().sub(current.target).multiplyScalar(factor)
      offset.setLength(THREE.MathUtils.clamp(offset.length(), current.minDistance, current.maxDistance))
      camera.position.copy(current.target).add(offset)
      current.update()
    }
    return {
      zoomIn: () => dolly(0.8),
      zoomOut: () => dolly(1.25),
      reset: () => controls.current?.reset(),
    }
  }, [camera])

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      autoRotate={autoRotate}
      autoRotateSpeed={1.1}
      enableDamping
      enablePan={false}
      enabled={interactive}
      enableZoom={interactive}
      minDistance={1.6}
      maxDistance={9}
    />
  )
}

function LoadingIndicator() {
  const { progress, active } = useProgress()
  if (!active) return null
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className="flex flex-col items-center gap-2 font-mono text-xs text-muted-foreground" role="status">
        <div className="h-1 w-28 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-all" style={{ width: `${Math.round(progress)}%` }} />
        </div>
        <span>Loading model {Math.round(progress)}%</span>
      </div>
    </div>
  )
}

export default function ModelCanvas({
  url,
  autoRotate,
  wireframe,
  interactive = true,
  controllerRef,
  onLoaded,
  onError,
}: ModelCanvasProps) {
  return (
    <div className="relative size-full">
    <LoadingIndicator />
    <Canvas camera={{ position: [0, 0.4, 4.4], fov: 40 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
      <ambientLight intensity={0.35} />
      <directionalLight position={[3, 4, 5]} intensity={1.4} />

      <ModelErrorBoundary key={url} onError={onError}>
        <Suspense fallback={null}>
          <Model url={url} wireframe={wireframe} onLoaded={onLoaded} />
        </Suspense>
      </ModelErrorBoundary>

      <ContactShadows position={[0, -1.25, 0]} opacity={0.55} scale={8} blur={2.4} far={3} color="#000000" />

      <Environment resolution={256}>
        <Lightformer form="rect" intensity={2.5} color="#ffffff" position={[0, 4, 2]} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={3} color="#4f7cff" position={[-5, 1, 0]} rotation-y={Math.PI / 2} scale={[4, 6, 1]} />
        <Lightformer form="rect" intensity={3} color="#8b5cf6" position={[5, 1, -1]} rotation-y={-Math.PI / 2} scale={[4, 6, 1]} />
        <Lightformer form="ring" intensity={1.5} color="#ffffff" position={[0, 0, -6]} scale={3} />
      </Environment>

      <Controls autoRotate={autoRotate} interactive={interactive} controllerRef={controllerRef} />
    </Canvas>
    </div>
  )
}
