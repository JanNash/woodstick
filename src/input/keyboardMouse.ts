import type { Command, CommandSink } from '../sim/commands.ts';

const MOUSE_SENSITIVITY = 0.0022;
const MAX_PITCH = (85 * Math.PI) / 180;

/**
 * Keyboard + mouse → Commands. Keys are held state; the current intent is pushed as a
 * 'move' command whenever it changes. The sim applies the latest intent every tick, so
 * distance doesn't depend on frame rate. Yaw/pitch are local state: the camera uses them
 * directly (responsive look) and they ride along in move commands.
 */
export class KeyboardMouseInput {
  yaw: number;
  pitch = 0;
  enabled = false;
  private readonly keys = new Set<string>();
  private lastSent = '';
  private readonly onKeyDownExtra = new Map<string, (e: KeyboardEvent) => void>();

  private readonly sink: CommandSink;
  private readonly lockTarget: HTMLElement;

  constructor(sink: CommandSink, lockTarget: HTMLElement, initialYaw = 0) {
    this.sink = sink;
    this.lockTarget = lockTarget;
    this.yaw = initialYaw;
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      this.keys.add(e.code);
      const action = this.onKeyDownExtra.get(e.code);
      if (action) {
        e.preventDefault(); // e.g. F3 is "find" in Firefox
        if (!e.repeat) action(e);
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.enabled || document.pointerLockElement !== this.lockTarget) return;
      this.yaw -= e.movementX * MOUSE_SENSITIVITY;
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch - e.movementY * MOUSE_SENSITIVITY));
    });
  }

  /** Register a one-shot key action (debug keys etc.). */
  onKey(code: string, fn: (e: KeyboardEvent) => void): void {
    this.onKeyDownExtra.set(code, fn);
  }

  clearHeld(): void {
    this.keys.clear();
  }

  /** Call once per frame. */
  update(): void {
    const k = this.keys;
    const active = this.enabled;
    const forward = active ? (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) : 0;
    const right = active ? (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) : 0;
    const sprint = active && (k.has('ShiftLeft') || k.has('ShiftRight'));
    // Up/down only matter in the dev fly mode: E or Space up, Q down.
    const up = active ? (k.has('KeyE') || k.has('Space') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0) : 0;
    const cmd: Command = { type: 'move', forward, right, sprint, yaw: this.yaw, pitch: this.pitch, up };
    // Send on intent change, and at least when look changed noticeably (sim needs yaw for direction).
    const key = `${forward}|${right}|${sprint}|${up}|${this.yaw.toFixed(3)}|${this.pitch.toFixed(3)}`;
    if (key !== this.lastSent) {
      this.lastSent = key;
      this.sink.push(cmd);
    }
  }
}
