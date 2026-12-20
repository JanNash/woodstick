/**
 * The hand-painted act sign beside the stage (plan M6): a canvas texture on the sign
 * board's front face, repainted when the text changes.
 */
import * as THREE from 'three';
import { hash01 } from '../../core/math.ts';
import { signBoard } from '../props.ts';

export interface SignText {
  /** Small line on top ("Now", "Next"); empty for none. */
  kicker: string;
  title: string;
  /** Seeds the colours and the wobble of the lettering. */
  seed: string;
}

const FONT = '"Marker Felt", "Segoe Print", "Comic Sans MS", cursive';
const PAINTS = ['#f2c14e', '#e86a33', '#5fb49c', '#e9e3c9', '#d65780', '#7fb3d5', '#f4a259'];
const BOARDS = ['#2e4a3f', '#3b2a4a', '#5a2a1e', '#1f3a4f', '#4a3b1f'];

/** Split a name into at most `maxLines` lines of roughly even length, at word breaks. */
export function signLines(text: string, maxLines = 3, maxChars = 16): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (text.length <= maxChars || words.length < 2) return [text];
  const lines = Math.min(maxLines, words.length, Math.ceil(text.length / maxChars));
  const target = text.length / lines;
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && next.length > target && out.length < lines - 1) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  out.push(cur);
  return out;
}

export class StageSign {
  readonly mesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly texture: THREE.CanvasTexture;
  private shown = '';

  /** `w`, `h`, `d`: the sign prop's box; position and rotation of the prop in the world. */
  constructor(w: number, h: number, d: number, position: THREE.Vector3, rotY: number) {
    const { boardY, boardH } = signBoard(h);
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = Math.round((1024 * boardH) / w);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(w * 0.97, boardH * 0.95).translate(0, boardY, d / 2 + 0.004);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
      map: this.texture,
      // Lit as if by a lamp, so it stays readable at night; no extra light (constant light count).
      emissive: 0xffffff,
      emissiveMap: this.texture,
      emissiveIntensity: 0.55,
    }));
    this.mesh.name = 'stage-sign';
    this.mesh.position.copy(position);
    this.mesh.rotation.y = rotY;
    this.mesh.receiveShadow = true;
  }

  show(text: SignText): void {
    const key = `${text.kicker}|${text.title}|${text.seed}`;
    if (key === this.shown) return;
    this.shown = key;
    this.paint(text);
    this.texture.needsUpdate = true;
  }

  private paint(text: SignText): void {
    const c = this.canvas.getContext('2d');
    if (!c) return;
    const W = this.canvas.width, H = this.canvas.height;
    const r = (k: number) => hash01(`${text.seed}/${k}`);
    const paint = PAINTS[Math.floor(r(1) * PAINTS.length)]!;
    const accent = PAINTS[(Math.floor(r(1) * PAINTS.length) + 1 + Math.floor(r(2) * (PAINTS.length - 1))) % PAINTS.length]!;
    // Board: painted ground with brush streaks.
    c.fillStyle = BOARDS[Math.floor(r(3) * BOARDS.length)]!;
    c.fillRect(0, 0, W, H);
    c.globalAlpha = 0.08;
    for (let i = 0; i < 40; i++) {
      c.fillStyle = i % 2 ? '#000' : '#fff';
      c.fillRect(0, r(10 + i) * H, W, 2 + r(60 + i) * 6);
    }
    c.globalAlpha = 1;
    // A wobbly painted border.
    c.strokeStyle = accent;
    c.lineWidth = 10;
    c.lineJoin = 'round';
    c.beginPath();
    const m = 22;
    const pts = 24;
    for (let i = 0; i <= pts * 4; i++) {
      const side = Math.floor(i / pts) % 4, u = (i % pts) / pts;
      const j = (r(100 + i) - 0.5) * 6;
      const [x, y] = side === 0 ? [m + u * (W - 2 * m), m + j] : side === 1 ? [W - m + j, m + u * (H - 2 * m)] : side === 2 ? [W - m - u * (W - 2 * m), H - m + j] : [m + j, H - m - u * (H - 2 * m)];
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
    // Lettering: each letter slightly tilted and bobbing, like hand-painted.
    let top = H * 0.12;
    if (text.kicker) {
      c.font = `${Math.round(H * 0.13)}px ${FONT}`;
      c.fillStyle = accent;
      c.textAlign = 'center';
      c.textBaseline = 'top';
      c.fillText(text.kicker, W / 2, top);
      top += H * 0.18;
    }
    const lines = signLines(text.title);
    const avail = H - top - H * 0.1;
    let size = Math.min(H * 0.32, avail / lines.length / 1.1);
    c.font = `${Math.round(size)}px ${FONT}`;
    const widest = Math.max(...lines.map((l) => c.measureText(l).width));
    if (widest > W * 0.86) size *= (W * 0.86) / widest;
    c.font = `${Math.round(size)}px ${FONT}`;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    lines.forEach((line, li) => {
      const y = top + (li + 0.5) * (avail / lines.length);
      let x = (W - c.measureText(line).width) / 2;
      [...line].forEach((ch, k) => {
        const cw = c.measureText(ch).width;
        c.save();
        c.translate(x + cw / 2, y + (r(200 + li * 50 + k) - 0.5) * size * 0.08);
        c.rotate((r(400 + li * 50 + k) - 0.5) * 0.12);
        c.fillStyle = 'rgba(0,0,0,0.35)';
        c.fillText(ch, -cw / 2 + 3, 3);
        c.fillStyle = paint;
        c.fillText(ch, -cw / 2, 0);
        c.restore();
        x += cw;
      });
    });
  }
}
