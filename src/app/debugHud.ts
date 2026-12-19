import type { Sim } from '../sim/sim.ts';
import { formatFestivalTime } from '../content/time.ts';
import { dominantPhase, phaseWeights } from '../sim/sun.ts';
import { scaleLabel } from './screens.ts';

/** F3 debug HUD (text only). Audio rows join in M4. */
export class DebugHud {
  private readonly el = document.createElement('div');
  private visible = false;
  private fps = 60;
  private speed = 0;

  constructor() {
    this.el.className = 'debug-hud';
    this.el.hidden = true;
    document.body.append(this.el);
  }

  toggle(): void {
    this.visible = !this.visible;
    this.el.hidden = !this.visible;
  }

  update(dt: number, sim: Sim, festivalTime: number, sunElevation: number): void {
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    const a = sim.previous.player.pos;
    const b = sim.current.player.pos;
    const tickDt = sim.current.simTime - sim.previous.simTime;
    if (tickDt > 0) this.speed += (Math.hypot(b.x - a.x, b.z - a.z) / tickDt - this.speed) * 0.2;
    else this.speed = 0;
    if (!this.visible) return;
    this.el.textContent = [
      `fps    ${this.fps.toFixed(0)}`,
      `pos    x ${b.x.toFixed(1)}  y ${b.y.toFixed(2)}  z ${b.z.toFixed(1)}`,
      `speed  ${this.speed.toFixed(2)} m/s (horizontal)`,
      `tick   ${sim.current.tick}${sim.current.paused ? '  (paused)' : ''}`,
      `time   ${formatFestivalTime(festivalTime)}  scale ${scaleLabel(Math.round(sim.current.clock.scale1 * 100) / 100)}`,
      `sun    ${sunElevation.toFixed(1)}°  phase ${dominantPhase(phaseWeights(festivalTime))}`,
    ].join('\n');
  }
}
