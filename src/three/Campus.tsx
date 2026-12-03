import { useMemo, useRef, useEffect } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, Html } from '@react-three/drei'
import * as THREE from 'three'
import { useApp } from '../store'
import { useHour } from '../ui/useData'
import type { Building } from '../data/profiles'

export const C = { solar: '#f6c344', grid: '#3d9bff', diesel: '#ff8a3d', save: '#2fd18b', co2: '#ff5a5f', text: '#eef4f0' }

const P = { hub: new THREE.Vector3(0, 0.4, 0.6), grid: new THREE.Vector3(14, 0, -10), dgOld: new THREE.Vector3(10.4, 0, 9.4), dgNew: new THREE.Vector3(13, 0, 9.4), battery: new THREE.Vector3(-10, 0, 8.6) }

const FOCUS: Record<string, { pos: [number, number, number]; target: [number, number, number] }> = {
  overview: { pos: [25, 21, 25], target: [0, 0, 0] },
  solar: { pos: [-17, 14, 12], target: [-1, 1, -2] },
  grid: { pos: [30, 14, 2], target: [11, 2, -7] },
  diesel: { pos: [24, 12, 24], target: [10, 1, 7] },
  ledger: { pos: [10, 14, 18], target: [0, 1, 0] },
}

function windowTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d')!
  g.fillStyle = '#000'; g.fillRect(0, 0, 64, 128)
  for (let y = 8; y < 128; y += 16) for (let x = 6; x < 64; x += 14) { g.fillStyle = Math.random() > .25 ? '#ffd58a' : '#3a2a10'; g.fillRect(x, y, 8, 8) }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t
}
function wallTexture(base: string) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d')!
  g.fillStyle = base; g.fillRect(0, 0, 64, 128)
  for (let y = 8; y < 128; y += 16) for (let x = 6; x < 64; x += 14) { g.fillStyle = '#2b3b45'; g.fillRect(x, y, 8, 8) }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t
}
function panelTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d')!
  g.fillStyle = '#132544'; g.fillRect(0, 0, 128, 64); g.strokeStyle = '#4c6a92'; g.lineWidth = 2
  for (let x = 0; x <= 128; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 64); g.stroke() }
  for (let y = 0; y <= 64; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke() }
  return new THREE.CanvasTexture(c)
}

function BuildingMesh({ b, night, label, kw, onClick }: { b: Building; night: number; label: boolean; kw: number; onClick: () => void }) {
  const h = b.floors * 0.9
  const tex = useMemo(() => { const t = windowTexture(); t.repeat.set(Math.max(1, b.w), b.floors / 2); return t }, [b.w, b.floors])
  const ptex = useMemo(panelTexture, [])
  const col = b.kind === 'hostel' ? '#b9b3a3' : b.kind === 'utility' ? '#7c8a8f' : '#c9c5b8'
  const wall = useMemo(() => { const t = wallTexture(col); t.repeat.set(Math.max(1, b.w), b.floors / 2); return t }, [col, b.w, b.floors])
  return (
    <group position={[b.x, 0, b.z]} onClick={(e) => { e.stopPropagation(); onClick() }}>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[b.w, h, b.d]} />
        <meshStandardMaterial map={wall} roughness={0.85} emissive="#ffcc80" emissiveMap={tex} emissiveIntensity={night * 1.1} />
      </mesh>
      <mesh position={[0, h + 0.05, 0]} castShadow><boxGeometry args={[b.w + 0.12, 0.1, b.d + 0.12]} /><meshStandardMaterial color="#5b6260" roughness={0.9} /></mesh>
      {b.roofSolar && <group position={[0, h + 0.22, 0]}>
        {Array.from({ length: Math.max(2, Math.floor(b.w / 0.9)) }).map((_, k, arr) => (
          <mesh key={k} position={[-b.w / 2 + 0.45 + k * ((b.w - 0.9) / Math.max(1, arr.length - 1)), 0, 0]} rotation={[-0.35, 0, 0]} castShadow>
            <boxGeometry args={[0.8, 0.04, b.d * 0.7]} />
            <meshStandardMaterial map={ptex} metalness={0.5} roughness={0.25} emissive={C.solar} emissiveIntensity={(1 - night) * 0.18} />
          </mesh>))}
      </group>}
      {label && <Html position={[0, h + 0.9, 0]} center distanceFactor={22} zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}>
        <div className="chip3d"><span>{b.name}</span><b>{kw.toFixed(0)}<i> kW</i></b></div>
      </Html>}
    </group>
  )
}

function Tower({ p }: { p: THREE.Vector3 }) {
  return <group position={p}>
    {[[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]].map(([x, z], k) =>
      <mesh key={k} position={[x * 0.6, 2.6, z * 0.6]} rotation={[z * 0.12, 0, -x * 0.12]} castShadow><boxGeometry args={[0.09, 5.2, 0.09]} /><meshStandardMaterial color="#8d9aa7" metalness={0.6} roughness={0.4} /></mesh>)}
    {[2, 3.6, 4.8].map((y, k) => <mesh key={k} position={[0, y, 0]}><boxGeometry args={[2.4 - k * 0.5, 0.09, 0.09]} /><meshStandardMaterial color="#8d9aa7" metalness={0.6} /></mesh>)}
  </group>
}

function Genset({ p, label, running, old }: { p: THREE.Vector3; label: string; running: boolean; old: boolean }) {
  const smoke = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (!smoke.current) return
    smoke.current.children.forEach((m, k) => {
      const t = (clock.elapsedTime * 0.6 + k / 6) % 1
      m.position.set(Math.sin(k * 2 + clock.elapsedTime) * 0.15 * t, 1.6 + t * 2.4, 0); m.scale.setScalar(0.15 + t * 0.45)
      ;((m as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = running ? (1 - t) * 0.5 : 0
    })
  })
  return <group position={p}>
    <mesh position={[0, 0.55, 0]} castShadow><boxGeometry args={[1.9, 1.1, 1.1]} /><meshStandardMaterial color={old ? '#7a5a40' : '#4f6b5d'} roughness={0.6} metalness={0.3} emissive={C.diesel} emissiveIntensity={running ? 0.35 : 0} /></mesh>
    <mesh position={[0.6, 1.3, 0]}><cylinderGeometry args={[0.09, 0.09, 0.5, 8]} /><meshStandardMaterial color="#333" /></mesh>
    <group ref={smoke} position={[0.6, 0, 0]}>{Array.from({ length: 6 }).map((_, k) => <mesh key={k}><sphereGeometry args={[0.5, 8, 6]} /><meshStandardMaterial color="#8c8378" transparent opacity={0} depthWrite={false} /></mesh>)}</group>
    <Html position={[0, 2.1, 0]} center distanceFactor={22} zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}><div className={'chip3d ' + (running ? 'hot' : '')}><span>{label}</span><b>{running ? 'running' : 'standby'}</b></div></Html>
  </group>
}

/** Animated particles along a curve. Speed and density follow the energy flow (kW). */
function Flow({ from, to, color, kw, maxKw, lift = 3 }: { from: THREE.Vector3; to: THREE.Vector3; color: string; kw: number; maxKw: number; lift?: number }) {
  const N = 26
  const ref = useRef<THREE.InstancedMesh>(null)
  const curve = useMemo(() => { const m = from.clone().add(to).multiplyScalar(0.5); m.y += lift; return new THREE.QuadraticBezierCurve3(from.clone().setY(from.y + 0.6), m, to.clone().setY(to.y + 0.6)) }, [from, to, lift])
  const line = useMemo(() => new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(40)), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.1 })), [curve, color])
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const k = Math.min(1, kw / Math.max(maxKw, 1))
  useFrame(({ clock }) => {
    if (!ref.current) return
    const show = Math.round(N * Math.max(k, kw > 0.5 ? 0.15 : 0))
    for (let j = 0; j < N; j++) {
      const t = ((clock.elapsedTime * (0.12 + k * 0.25)) + j / N) % 1
      dummy.position.copy(curve.getPoint(t)); dummy.scale.setScalar(j < show ? 0.09 + k * 0.06 : 0.0001); dummy.updateMatrix()
      ref.current.setMatrixAt(j, dummy.matrix)
    }
    ref.current.instanceMatrix.needsUpdate = true
  })
  return <group>
    <primitive object={line} material-opacity={kw > 0.5 ? 0.35 : 0.06} />
    <instancedMesh ref={ref} args={[undefined, undefined, N]}><sphereGeometry args={[1, 8, 6]} /><meshBasicMaterial color={color} toneMapped={false} /></instancedMesh>
  </group>
}

function Trees() {
  const ref = useRef<THREE.InstancedMesh>(null)
  const pts = useMemo(() => { const a: [number, number, number][] = []; let s = 11
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647
    for (let k = 0; k < 90; k++) { const ang = r() * Math.PI * 2, rad = 13 + r() * 9; a.push([Math.cos(ang) * rad, 0, Math.sin(ang) * rad * 0.85]) }
    for (let k = 0; k < 24; k++) a.push([-14 + r() * 28, 0, -1 + r() * 2 > 0 ? 10.8 + r() : -9.5 - r()])
    return a }, [])
  useEffect(() => { const d = new THREE.Object3D(); pts.forEach((p, k) => { d.position.set(p[0], 0.7, p[2]); d.scale.setScalar(0.7 + (k % 5) * 0.12); d.updateMatrix(); ref.current!.setMatrixAt(k, d.matrix) }); ref.current!.instanceMatrix.needsUpdate = true }, [pts])
  return <instancedMesh ref={ref} args={[undefined, undefined, pts.length]} castShadow><icosahedronGeometry args={[0.75, 0]} /><meshStandardMaterial color="#2f6b43" flatShading roughness={0.9} /></instancedMesh>
}

function CameraRig() {
  const focus = useApp(s => s.focus)
  const { camera } = useThree()
  const ctl = useRef<any>(null)
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null)
  useEffect(() => {
    const narrow = window.innerWidth < 760
    const f = FOCUS[focus || 'overview'] || FOCUS.overview
    const pos = new THREE.Vector3(...f.pos).multiplyScalar(narrow ? 1.45 : 1)
    goal.current = { pos, target: new THREE.Vector3(...f.target) }
  }, [focus])
  useFrame(() => {
    if (!goal.current || !ctl.current) return
    camera.position.lerp(goal.current.pos, 0.06); ctl.current.target.lerp(goal.current.target, 0.08); ctl.current.update()
    if (camera.position.distanceTo(goal.current.pos) < 0.05) goal.current = null
  })
  return <OrbitControls ref={ctl} enableDamping makeDefault maxPolarAngle={Math.PI / 2.15} minDistance={8} maxDistance={60} onStart={() => (goal.current = null)} />
}

function Scene() {
  const h = useHour()
  const profile = useApp(s => s.profile); const open = useApp(s => s.open)
  const hr = new Date(h.t).getHours() + 0.5
  const sunUp = hr > 6 && hr < 18.5
  const night = sunUp ? Math.max(0, 1 - Math.sin(((hr - 6) / 12.5) * Math.PI) * 3) : 1
  const ang = ((hr - 6) / 12.5) * Math.PI
  const sunPos = new THREE.Vector3(Math.cos(ang) * -30, Math.max(2, Math.sin(ang) * 26), -12)
  const sky = new THREE.Color('#0b1712').lerp(new THREE.Color('#203a33'), 1 - night)
  const { scene } = useThree()
  useEffect(() => { scene.background = sky; scene.fog = new THREE.Fog(sky, 40, 85) })
  const solarRoofs = profile.buildings.filter(b => b.roofSolar)
  const maxKw = Math.max(profile.avgLoadKw * 2.2, profile.kwp)
  const flowHub = (b: Building) => new THREE.Vector3(b.x, b.floors * 0.9, b.z)
  return <>
    <hemisphereLight args={['#cfe3ff', '#16241c', 0.35 + (1 - night) * 0.45]} />
    <directionalLight position={sunPos} intensity={sunUp ? 0.4 + (1 - night) * 1.4 : 0.08} color={sunUp ? '#fff1d0' : '#8fa6ff'} castShadow
      shadow-mapSize={[2048, 2048]} shadow-camera-left={-30} shadow-camera-right={30} shadow-camera-top={30} shadow-camera-bottom={-30} />
    {sunUp && <mesh position={sunPos.clone().multiplyScalar(0.9)}><sphereGeometry args={[1.4, 24, 16]} /><meshBasicMaterial color="#ffd77a" toneMapped={false} /></mesh>}
    {!sunUp && <mesh position={[-24, 22, -20]}><sphereGeometry args={[1, 24, 16]} /><meshBasicMaterial color="#dfe8ff" /></mesh>}
    {/* ground, campus pad, roads */}
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[160, 160]} /><meshStandardMaterial color="#13261b" roughness={1} /></mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} receiveShadow><circleGeometry args={[17, 64]} /><meshStandardMaterial color="#1c3527" roughness={1} /></mesh>
    {[[0, 0.02, 0.6, 30, 1.1], [0, 0.02, 0.6, 1.1, 22]].map((r, k) => <mesh key={k} rotation={[-Math.PI / 2, 0, 0]} position={[r[0], r[1], r[2]]} receiveShadow><planeGeometry args={[r[3], r[4]]} /><meshStandardMaterial color="#2c3532" roughness={1} /></mesh>)}
    <Trees />
    {profile.buildings.map(b => <BuildingMesh key={b.id} b={b} night={night} label kw={h.load * b.share}
      onClick={() => open(b.roofSolar ? 'solar' : b.kind === 'utility' ? 'surplus' : 'grid', b.roofSolar ? 'solar' : null)} />)}
    {/* main LT panel hub */}
    <group position={P.hub} onClick={(e) => { e.stopPropagation(); open('ledger', 'ledger') }}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.7, 0.9, 48]} /><meshBasicMaterial color={C.save} transparent opacity={0.7} toneMapped={false} /></mesh>
      <mesh position={[0, 0.5, 0]}><boxGeometry args={[0.8, 1, 0.5]} /><meshStandardMaterial color="#cfd7d2" metalness={0.4} roughness={0.4} /></mesh>
      <Html position={[0, 2.2, 0]} center distanceFactor={20} zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}><div className="chip3d hub"><span>Campus load · LT panel</span><b>{h.load.toFixed(0)}<i> kW</i></b></div></Html>
    </group>
    {/* grid */}
    <group onClick={(e) => { e.stopPropagation(); open('grid') }}>
      <Tower p={P.grid} /><Tower p={new THREE.Vector3(24, 0, -18)} />
      <mesh position={[P.grid.x, 0.6, P.grid.z + 2.2]} castShadow><boxGeometry args={[2.2, 1.2, 1.4]} /><meshStandardMaterial color="#5e6e7a" metalness={0.5} roughness={0.5} emissive={C.grid} emissiveIntensity={h.grid > 1 ? 0.25 : 0} /></mesh>
      <Html position={[P.grid.x, 6.2, P.grid.z]} center distanceFactor={22} zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}><div className="chip3d grid"><span>Grid · CESC</span><b>{h.outage ? 'OUTAGE' : h.grid.toFixed(0)}<i>{h.outage ? '' : ' kW'}</i></b></div></Html>
    </group>
    <Flow from={new THREE.Vector3(24, 4.8, -18)} to={P.grid.clone().setY(4.2)} color={C.grid} kw={h.grid} maxKw={maxKw} lift={-1} />
    <Flow from={P.grid} to={P.hub} color={C.grid} kw={h.grid} maxKw={maxKw} />
    {/* diesel */}
    <group onClick={(e) => { e.stopPropagation(); open('diesel') }}>
      <Genset p={P.dgOld} label={`${profile.gens[0].name} · ${profile.gens[0].kva} kVA`} running={h.dieselOld > 0.1} old />
      <Genset p={P.dgNew} label={`${profile.gens[1].name} · ${profile.gens[1].kva} kVA`} running={h.dieselNew > 0.1} old={false} />
    </group>
    <Flow from={P.dgOld} to={P.hub} color={C.diesel} kw={h.dieselOld} maxKw={maxKw * 0.6} />
    <Flow from={P.dgNew} to={P.hub} color={C.diesel} kw={h.dieselNew} maxKw={maxKw * 0.6} />
    {/* battery (not installed) */}
    <group position={P.battery} onClick={(e) => { e.stopPropagation(); open('surplus') }}>
      <mesh position={[0, 0.6, 0]}><boxGeometry args={[2.4, 1.2, 1.2]} /><meshStandardMaterial color="#3b4a44" transparent opacity={0.55} /></mesh>
      <Html position={[0, 1.9, 0]} center distanceFactor={22} zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}><div className="chip3d dim"><span>Battery</span><b>not installed</b></div></Html>
    </group>
    {/* solar flows from each roof to hub, sized by that roof's share */}
    {solarRoofs.map(b => <Flow key={b.id} from={flowHub(b)} to={P.hub} color={C.solar} kw={h.solarUsed / solarRoofs.length} maxKw={profile.kwp / solarRoofs.length} />)}
    {h.export > 0.5 && <Flow from={P.hub} to={P.battery} color={C.save} kw={h.export} maxKw={profile.kwp * 0.5} />}
    {/* hub to buildings */}
    {profile.buildings.filter(b => !b.roofSolar).map(b => <Flow key={'o' + b.id} from={P.hub} to={flowHub(b)} color="#9fe8c4" kw={h.load * b.share} maxKw={maxKw * 0.25} lift={1.5} />)}
    <CameraRig />
  </>
}

export default function Campus() {
  const ok = useMemo(() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')) } catch { return false } }, [])
  if (!ok) return <div className="nogl">3D view not available on this device · all panels still work</div>
  return <Canvas shadows dpr={[1, 1.75]} camera={{ position: [25, 21, 25], fov: 38, near: 0.1, far: 200 }} gl={{ antialias: true }}>
    <Scene />
  </Canvas>
}
