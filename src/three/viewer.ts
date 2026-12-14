// The 3D window: one three.js scene that shows either the mannequin + warped pattern panels
// or a model file loaded from disk. Renders on demand (only when something changes).
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { BodyFrame, Limb, Ring } from './body'
import type { WarpResult } from './warp'
import { drawPanel } from './panel-texture'
import { loadModelFile } from './model-loader'

export type ViewerMode = 'garment' | 'model'
const MM = 0.001 // scene units are metres; the figure group is scaled from mm

function css(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}
function cssNumber(name: string, fallback: number): number {
  const v = parseFloat(css(name, ''))
  return Number.isFinite(v) ? v : fallback
}

export class Viewer {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100)
  private controls: OrbitControls
  private figure = new THREE.Group()
  private garment = new THREE.Group()
  readonly overlay = new THREE.Group() // extra layers (body grid) in mm
  private modelGroup = new THREE.Group()
  private mode: ViewerMode = 'garment'
  private bodyMat: THREE.MeshStandardMaterial
  private tubeMat: THREE.MeshBasicMaterial
  private style = { fill: '#6fb3e0', line: '#ffffff', accent: '#ff9f5a' }
  private opacity: number
  private frameBox = new THREE.Box3()
  private frame = 0

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.domElement.setAttribute('aria-label', '3D preview. Drag to rotate, scroll to zoom, right-drag or arrow keys to pan.')
    this.renderer.domElement.setAttribute('role', 'img')
    this.renderer.domElement.tabIndex = 0
    host.appendChild(this.renderer.domElement)

    this.scene.background = new THREE.Color(css('--viewer-bg', '#2b323a'))
    this.style = { fill: css('--garment-color', '#6fb3e0'), line: css('--garment-line', '#ffffff'), accent: css('--garment-accent', '#ff9f5a') }
    this.opacity = cssNumber('--garment-opacity', 0.8)
    this.bodyMat = new THREE.MeshStandardMaterial({ color: css('--mannequin-color', '#c8cdd3'), roughness: 0.85 })
    this.tubeMat = new THREE.MeshBasicMaterial({ color: this.style.accent })
    this.bodyMat.userData.shared = true
    this.tubeMat.userData.shared = true

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404850, 2.2))
    const key = new THREE.DirectionalLight(0xffffff, 1.6)
    key.position.set(1.5, 3, 2.5)
    const back = new THREE.DirectionalLight(0xffffff, 0.8)
    back.position.set(-1.5, 2, -2.5)
    this.scene.add(key, back)
    const gridColor = css('--viewer-grid', '#47515c')
    this.scene.add(new THREE.GridHelper(4, 40, gridColor, gridColor), this.figure, this.modelGroup)
    this.figure.scale.setScalar(MM)
    this.figure.add(this.garment, this.overlay)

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

  // Rebuild mannequin + panels. Keeps the camera where the user left it.
  setFigure(body: BodyFrame, warp: WarpResult | null): void {
    for (const child of [...this.figure.children]) if (child !== this.garment && child !== this.overlay) { dispose(child); this.figure.remove(child) }
    this.figure.add(new THREE.Mesh(loft(body.torso), this.bodyMat))
    for (const limb of [...body.arms, ...body.legs]) this.figure.add(limbMesh(limb, this.bodyMat))
    const head = new THREE.Mesh(new THREE.SphereGeometry(body.head.r, 32, 20), this.bodyMat)
    head.scale.set(0.85, 1.12, 0.95)
    head.position.y = body.head.y
    this.figure.add(head)

    dispose(this.garment)
    this.garment.clear()
    if (warp) {
      const textures = new Map<string, THREE.CanvasTexture>()
      for (const p of warp.panels) {
        let tex = textures.get(p.id)
        if (!tex) {
          tex = new THREE.CanvasTexture(drawPanel(p, this.style))
          tex.colorSpace = THREE.SRGBColorSpace
          tex.anisotropy = 4
          textures.set(p.id, tex)
        }
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.BufferAttribute(p.positions, 3))
        geo.setAttribute('uv', new THREE.BufferAttribute(p.uvs, 2))
        geo.setIndex(new THREE.BufferAttribute(p.indices, 1))
        geo.computeVertexNormals()
        const mat = new THREE.MeshStandardMaterial({
          map: tex, transparent: true, opacity: this.opacity, alphaTest: 0.35,
          side: THREE.DoubleSide, depthWrite: false, roughness: 0.8,
        })
        const mesh = new THREE.Mesh(geo, mat)
        mesh.name = p.id + (p.side < 0 ? ':left' : '')
        mesh.renderOrder = 2
        this.garment.add(mesh)
      }
      for (const t of warp.tubes) {
        if (t.pts.length < 2) continue
        const curve = new THREE.CatmullRomCurve3(t.pts.map((p) => new THREE.Vector3(...p)))
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(t.pts.length * 2, 16), 3, 6), this.tubeMat)
        tube.renderOrder = 3
        this.garment.add(tube)
      }
    }
    const first = this.frameBox.isEmpty()
    this.frameBox.set(new THREE.Vector3(-0.5, 0, -0.3), new THREE.Vector3(0.5, body.height * MM, 0.3))
    if (first) this.resetView()
    this.render()
  }

  requestRender(): void { this.render() }

  // Replace the overlay layer (body grid). Pass null to clear it.
  setOverlay(group: THREE.Group | null): void {
    dispose(this.overlay)
    this.overlay.clear()
    if (group) this.overlay.add(group)
    this.render()
  }

  async loadModel(file: File): Promise<string> {
    const obj = await loadModelFile(file, this.bodyMat)
    for (const c of [...this.modelGroup.children]) { dispose(c); this.modelGroup.remove(c) }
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

  // Preset camera angles in degrees around the vertical axis (0 = front).
  view(angleDeg: number, zoom = 1, target?: [number, number, number]): void {
    this.resetView()
    if (target) {
      const t = new THREE.Vector3(...target).multiplyScalar(MM)
      const off = this.camera.position.clone().sub(this.controls.target)
      this.controls.target.copy(t)
      this.camera.position.copy(t).add(off)
    }
    const off = this.camera.position.clone().sub(this.controls.target)
    off.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(angleDeg) - Math.atan2(off.x, off.z))
    off.multiplyScalar(zoom)
    this.camera.position.copy(this.controls.target).add(off)
    this.controls.update()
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

// ---- Geometry builders (mm) ------------------------------------------------

const SEGMENTS = 48

// Surface through horizontal ellipse rings (the rings are already smoothed in body.ts).
function loft(rings: Ring[]): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  for (const r of rings)
    for (let j = 0; j < SEGMENTS; j++) {
      const a = (j / SEGMENTS) * Math.PI * 2
      pos.push(Math.sin(a) * r.rx, r.y, Math.cos(a) * r.rz)
    }
  for (let i = 0; i < rings.length - 1; i++)
    for (let j = 0; j < SEGMENTS; j++) {
      const a = i * SEGMENTS + j, b = i * SEGMENTS + ((j + 1) % SEGMENTS)
      idx.push(a, a + SEGMENTS, b, b, a + SEGMENTS, b + SEGMENTS)
    }
  const c = pos.length / 3
  pos.push(0, rings[0].y, 0)
  for (let j = 0; j < SEGMENTS; j++) idx.push(c, j, (j + 1) % SEGMENTS)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// Arm or leg: a lathe (radius profile) turned to point along the limb direction.
function limbMesh(limb: Limb, mat: THREE.Material): THREE.Mesh {
  const pts = limb.profile.map(([r, d]) => new THREE.Vector2(r, -d))
  const smooth = new THREE.SplineCurve(pts).getPoints(40)
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(smooth, 32), mat)
  mesh.position.set(...limb.root)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...limb.dir).normalize())
  return mesh
}

export function dispose(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Sprite) {
      o.geometry?.dispose()
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      for (const m of mats) {
        if (!m) continue
        const map = (m as THREE.MeshStandardMaterial).map
        if (map) map.dispose()
        if (m !== undefined && (m as THREE.Material).userData?.shared !== true) (m as THREE.Material).dispose()
      }
    }
  })
}
