// The 3D window: one three.js scene that shows either the mannequin + garment shell
// or a model file loaded from disk. Renders on demand (only when something changes).
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { BodyFrame, GarmentShell, Limb, Ring } from './body'
import { loadModelFile } from './model-loader'

export type ViewerMode = 'garment' | 'model'
const MM = 0.001 // scene units are metres

function cssColor(name: string, fallback: string): THREE.Color {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return new THREE.Color(v || fallback)
}
function cssNumber(name: string, fallback: number): number {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name))
  return Number.isFinite(v) ? v : fallback
}

export class Viewer {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100)
  private controls: OrbitControls
  private figure = new THREE.Group()
  private modelGroup = new THREE.Group()
  private mode: ViewerMode = 'garment'
  private bodyMat: THREE.MeshStandardMaterial
  private garmentMat: THREE.MeshStandardMaterial
  private lineMat: THREE.LineBasicMaterial
  private frameBox = new THREE.Box3()
  private frame = 0

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.domElement.setAttribute('aria-label', '3D preview. Drag to rotate, scroll to zoom, right-drag or arrow keys to pan.')
    this.renderer.domElement.setAttribute('role', 'img')
    this.renderer.domElement.tabIndex = 0
    host.appendChild(this.renderer.domElement)

    this.scene.background = cssColor('--viewer-bg', '#2b323a')
    this.bodyMat = new THREE.MeshStandardMaterial({ color: cssColor('--mannequin-color', '#c8cdd3'), roughness: 0.85 })
    this.garmentMat = new THREE.MeshStandardMaterial({
      color: cssColor('--garment-color', '#6fb3e0'), roughness: 0.7, transparent: true,
      opacity: cssNumber('--garment-opacity', 0.6), side: THREE.DoubleSide, depthWrite: false,
    })
    this.lineMat = new THREE.LineBasicMaterial({ color: cssColor('--garment-line', '#ffffff') })

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404850, 2.2))
    const key = new THREE.DirectionalLight(0xffffff, 1.6)
    key.position.set(1.5, 3, 2.5)
    this.scene.add(key)
    const grid = new THREE.GridHelper(4, 40, cssColor('--viewer-grid', '#47515c'), cssColor('--viewer-grid', '#47515c'))
    this.scene.add(grid, this.figure, this.modelGroup)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.listenToKeyEvents(this.renderer.domElement)
    this.controls.addEventListener('change', () => this.render())

    new ResizeObserver(() => this.resize()).observe(host)
    this.resize()
  }

  setMode(mode: ViewerMode): void {
    this.mode = mode
    this.figure.visible = mode === 'garment'
    this.modelGroup.visible = mode === 'model'
    this.resetView()
  }

  // Rebuild mannequin + shell. Keeps the camera where the user left it.
  setFigure(body: BodyFrame, garment: GarmentShell | null): void {
    disposeChildren(this.figure)
    this.figure.add(new THREE.Mesh(loft(body.torso, true), this.bodyMat))
    for (const limb of [...body.arms, ...body.legs]) this.figure.add(limbMesh(limb, this.bodyMat))
    const head = new THREE.Mesh(new THREE.SphereGeometry(body.head.r * MM, 32, 20), this.bodyMat)
    head.scale.set(0.85, 1.12, 0.95)
    head.position.y = body.head.y * MM
    this.figure.add(head)
    if (garment) {
      this.figure.add(new THREE.Mesh(loft(garment.body, false), this.garmentMat))
      for (const s of garment.sleeves) this.figure.add(limbMesh(s, this.garmentMat, true))
      for (const r of garment.body) this.figure.add(ringLine(r, this.lineMat))
    }
    const first = this.frameBox.isEmpty()
    this.frameBox.set(new THREE.Vector3(-0.5, 0, -0.3), new THREE.Vector3(0.5, body.height * MM, 0.3))
    if (first) this.resetView()
    this.render()
  }

  async loadModel(file: File): Promise<string> {
    const obj = await loadModelFile(file, this.bodyMat)
    disposeChildren(this.modelGroup)
    // Normalise: centre on the floor and scale so the largest side is about 1.6 m.
    const box = new THREE.Box3().setFromObject(obj)
    const size = box.getSize(new THREE.Vector3())
    const scale = 1.6 / Math.max(size.x, size.y, size.z, 1e-6)
    obj.scale.setScalar(scale)
    const center = box.getCenter(new THREE.Vector3())
    obj.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale)
    this.modelGroup.add(obj)
    this.setMode('model')
    return file.name + ': ' + [size.x, size.y, size.z].map((n) => +n.toPrecision(4)).join(' × ') + ' (file units), shown scaled to fit'
  }

  resetView(): void {
    const box = this.mode === 'model' && this.modelGroup.children.length
      ? new THREE.Box3().setFromObject(this.modelGroup)
      : this.frameBox.isEmpty() ? new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.3), new THREE.Vector3(0.5, 1.8, 0.3)) : this.frameBox
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const fitH = size.y / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    const fitW = size.x / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / this.camera.aspect
    const dist = Math.max(fitH, fitW) * 1.15 + size.z / 2
    this.controls.target.copy(center)
    this.camera.position.set(center.x + dist * 0.35, center.y + size.y * 0.05, center.z + dist * 0.94)
    this.controls.update()
    this.render()
  }

  rotateBy(radians: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target)
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), radians)
    this.camera.position.copy(this.controls.target).add(offset)
    this.controls.update()
  }

  zoomBy(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(factor)
    this.camera.position.copy(this.controls.target).add(offset)
    this.controls.update()
  }

  private resize(): void {
    const w = Math.max(this.host.clientWidth, 1)
    const h = Math.max(this.host.clientHeight, 1)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.render()
  }

  private render(): void {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.renderer.render(this.scene, this.camera)
    })
  }
}

// ---- Geometry builders -----------------------------------------------------

const SEGMENTS = 48

// Smooth surface through horizontal ellipse rings (Catmull-Rom through the key rings).
function loft(rings: Ring[], capBottom: boolean): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(rings.map((r) => new THREE.Vector3(r.rx, r.y, r.rz)), false, 'centripetal')
  const samples = curve.getPoints(Math.max(rings.length * 10, 40))
  const pos: number[] = []
  const idx: number[] = []
  samples.forEach((s) => {
    for (let j = 0; j < SEGMENTS; j++) {
      const a = (j / SEGMENTS) * Math.PI * 2
      pos.push(Math.sin(a) * s.x * MM, s.y * MM, Math.cos(a) * s.z * MM)
    }
  })
  for (let i = 0; i < samples.length - 1; i++)
    for (let j = 0; j < SEGMENTS; j++) {
      const a = i * SEGMENTS + j, b = i * SEGMENTS + ((j + 1) % SEGMENTS)
      idx.push(a, a + SEGMENTS, b, b, a + SEGMENTS, b + SEGMENTS)
    }
  if (capBottom) {
    const c = pos.length / 3
    pos.push(0, samples[0].y * MM, 0)
    for (let j = 0; j < SEGMENTS; j++) idx.push(c, j, (j + 1) % SEGMENTS)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// Arm, leg or sleeve: a lathe (radius profile) turned to point along the limb direction.
function limbMesh(limb: Limb, mat: THREE.Material, open = false): THREE.Mesh {
  const pts = limb.profile.map(([r, d]) => new THREE.Vector2(r * MM, -d * MM))
  const smooth = new THREE.SplineCurve(pts).getPoints(open ? 24 : 40)
  const geo = new THREE.LatheGeometry(smooth, 32)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(limb.root[0] * MM, limb.root[1] * MM, limb.root[2] * MM)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...limb.dir).normalize())
  return mesh
}

function ringLine(r: Ring, mat: THREE.LineBasicMaterial): THREE.LineLoop {
  const pts: THREE.Vector3[] = []
  for (let j = 0; j < SEGMENTS; j++) {
    const a = (j / SEGMENTS) * Math.PI * 2
    pts.push(new THREE.Vector3(Math.sin(a) * r.rx * MM, r.y * MM, Math.cos(a) * r.rz * MM))
  }
  return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), mat)
}

function disposeChildren(group: THREE.Group): void {
  for (const child of [...group.children]) {
    child.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) o.geometry.dispose()
    })
    group.remove(child)
  }
}
