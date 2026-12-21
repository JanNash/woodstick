import * as THREE from 'three';
import type { Region } from '../content/schemas/map.ts';
import type { Terrain } from '../sim/terrain.ts';
import { createProps } from './props.ts';
import { Post } from './post.ts';
import type { Atmosphere } from '../content/schemas/config.ts';
import { createTerrainMesh } from './terrain.ts';

/** Minimal M0 renderer: scene, camera, resize. Later milestones add terrain, sky, figures. */
export class Renderer {
  readonly three: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** Bloom, tone mapping, grade (M7); created by enablePost once the config is known. */
  post: Post | null = null;

  constructor(container: HTMLElement) {
    this.three = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.three.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.three.outputColorSpace = THREE.SRGBColorSpace;
    container.append(this.three.domElement);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2500);
    this.camera.rotation.order = 'YXZ';
    this.three.toneMapping = THREE.ACESFilmicToneMapping;
    // Sun/moon shadows only (plan §4.2 item 8); point and spot lights cast none.
    this.three.shadowMap.enabled = true;
    // PCFSoftShadowMap was removed in three r18x (it silently falls back to PCF); edge
    // softness now comes from the light's shadow.radius (atmosphere.shadows.softness).
    this.three.shadowMap.type = THREE.PCFShadowMap;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  enablePost(atmosphere: Atmosphere): Post {
    this.post = new Post(this.three, this.scene, this.camera, atmosphere);
    this.resize();
    return this.post;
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
    this.post?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(dt = 0): void {
    if (this.post) this.post.render(dt);
    else this.three.render(this.scene, this.camera);
  }
}
