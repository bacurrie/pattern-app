// Load a local 3D file (.glb, .gltf, .obj, .stl) into a three.js object.
// .gltf files only work when their buffers and textures are embedded (one self-contained file).
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'

export const MODEL_ACCEPT = '.glb,.gltf,.obj,.stl'

export async function loadModelFile(file: File, fallback: THREE.Material): Promise<THREE.Object3D> {
  const ext = file.name.toLowerCase().split('.').pop()
  if (ext === 'glb' || ext === 'gltf') {
    const data = ext === 'glb' ? await file.arrayBuffer() : await file.text()
    const gltf = await new GLTFLoader().parseAsync(data, '')
    return gltf.scene
  }
  if (ext === 'obj') {
    const obj = new OBJLoader().parse(await file.text())
    obj.traverse((o) => { if (o instanceof THREE.Mesh) o.material = fallback })
    return obj
  }
  if (ext === 'stl') {
    const geo = new STLLoader().parse(await file.arrayBuffer())
    geo.computeVertexNormals()
    return new THREE.Mesh(geo, fallback)
  }
  throw new Error('Unsupported file type: .' + ext + ' (use .glb, .gltf, .obj or .stl)')
}
