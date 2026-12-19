import * as THREE from 'three';

/** Minimal M0 renderer: scene, camera, resize. Later milestones add terrain, sky, figures. */
export class Renderer {
  readonly three: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  constructor(container: HTMLElement) {
    this.three = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.three.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.three.outputColorSpace = THREE.SRGBColorSpace;
    container.append(this.three.domElement);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 3000);
    this.camera.rotation.order = 'YXZ';
    this.scene.background = new THREE.Color('#3a2a3f');
    // Placeholder ground until M2 terrain.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: '#4c5a2e' }),
    );
    this.scene.add(ground, new THREE.HemisphereLight('#ffd8a8', '#2a2018', 1.2));
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  get canvas(): HTMLCanvasElement {
    return this.three.domElement;
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.three.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(): void {
    this.three.render(this.scene, this.camera);
  }
}
