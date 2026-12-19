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
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2500);
    this.camera.rotation.order = 'YXZ';
    this.three.toneMapping = THREE.ACESFilmicToneMapping;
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
