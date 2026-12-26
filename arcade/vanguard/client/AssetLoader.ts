import type { Group } from 'three'

// Blender exports should face +Z with the origin on the ground and one unit per metre.
// Keep the GLB decoder out of the initial bundle until an authored model is requested.
export async function loadModel(url: string): Promise<Group> {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const { scene } = await new GLTFLoader().loadAsync(url)
  scene.traverse(node => {
    node.castShadow = true
    node.receiveShadow = true
  })
  return scene
}
