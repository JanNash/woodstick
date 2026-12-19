import * as THREE from 'three';
import type { Region } from '../content/schemas/map.ts';
import type { Terrain } from '../sim/terrain.ts';
import { createProps } from './props.ts';
import { createTerrainMesh } from './terrain.ts';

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
    this.scene.background = new THREE.Color('#c9a27a');
    // Placeholder light until the M3 sky/lighting pass.
    const sun = new THREE.DirectionalLight('#ffd2a0', 1.6);
    sun.position.set(-200, 120, 80);
    this.scene.add(new THREE.HemisphereLight('#ffd8a8', '#2a2018', 1.1), sun);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Add the static world of one region (terrain + props). */
  addRegion(region: Region, terrain: Terrain): void {
    this.scene.add(createTerrainMesh(region, terrain), createProps(region, terrain));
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
