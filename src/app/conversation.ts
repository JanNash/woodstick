import type { ContentRegistry } from '../content/registry.ts';
import type { Npc as NpcDef } from '../content/schemas/npc.ts';
import { DialogueUi } from '../dialogue/dialogueUi.ts';
import { InkRunner, type InkGameView } from '../dialogue/inkRunner.ts';
import { pickTarget, type TargetCapsule, type V3 } from '../dialogue/targeting.ts';
import type { CommandSink } from '../sim/commands.ts';
import { INTERACT_RANGE } from '../sim/sim.ts';
import { sunPosition } from '../sim/sun.ts';
import { SEATED } from '../sim/systems/npcs.ts';
import type { SimEvent } from '../sim/events.ts';
import type { Snapshot } from '../sim/world.ts';

/** What the conversation controller needs from the rest of the app. */
export interface ConversationHost {
  sink: CommandSink;
  registry: ContentRegistry;
  snapshot(): Snapshot;
  /** Release the mouse for clicking replies (without pausing). */
  releaseMouse(): void;
  /** Take the mouse back (inside a click or key press); if refused, leave it free. */
  lookAgain(): void;
  /** The mouse stays free (no gesture to take it back): show the badge, a click looks again. */
  mouseReleased(): void;
  /** Game paused: dialogue keys do nothing. */
  paused(): boolean;
  /** Conversation focus on the audio (null = none). */
  setAudioFocus(npc: string | null): void;
  /** The player's look direction, eased towards the partner while talking. */
  look: { yaw: number; pitch: number };
  eyeHeight: number;
}

/** Seated figures' heads are lower; this share of their height is the capsule. */
const SEATED_SHARE = 0.65;
/** How long the player's parting words stay on screen before the panel closes, ms. */
const PARTING_MS = 1200;
/** How quickly the view turns to the partner, 1/s. */
const TURN_RATE = 6;

/**
 * Talking to NPCs (plan M8): look-at prompt, E to talk, the Ink story in a panel, and the
 * focus on the partner (mouse released, view turned to them, audio focus). The sim owns
 * who talks to whom; this only reacts to its events and sends commands.
 */
export class Conversation {
  private readonly host: ConversationHost;
  private readonly ui = new DialogueUi();
  private readonly prompt: HTMLDivElement;
  private readonly defs = new Map<string, NpcDef>();
  private runner: InkRunner | null = null;
  private partner: string | null = null;
  /** NPC under the crosshair that can be talked to. */
  private target: string | null = null;
  /** Pending close after the player's parting words. */
  private partingTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: ConversationHost) {
    this.host = host;
    for (const n of host.registry.npcs) this.defs.set(n.id, n);
    this.prompt = document.createElement('div');
    this.prompt.className = 'interact-prompt';
    this.prompt.hidden = true;
    document.body.appendChild(this.prompt);
    this.ui.onChoice((i) => this.choose(i));
    this.ui.onLeave(() => this.leave());
    window.addEventListener('keydown', (e) => {
      // Esc is never used (owner: it drops Firefox out of full screen); E leaves.
      if (!this.ui.open || e.repeat || this.host.paused()) return;
      if (this.ui.key(e.code)) e.preventDefault();
    });
  }

  get active(): boolean {
    return this.partner !== null;
  }

  /** E: talk to whoever is under the crosshair. */
  interact(): void {
    if (this.partner || !this.target) return;
    this.host.sink.push({ type: 'interact', target: this.target });
  }

  handle(e: SimEvent): void {
    if (e.type === 'dialogueStarted') this.open(e.npc);
    else if (e.type === 'dialogueEnded' && e.npc === this.partner) {
      // The sim ended it (teleport, walked apart, the NPC left): the mouse stays free.
      this.close();
      this.host.mouseReleased();
    }
  }

  /** Per frame: the look-at prompt, or easing the view towards the partner. */
  update(dt: number, eye: V3, dir: V3, canTarget: boolean): void {
    const snap = this.host.snapshot();
    if (this.partner) {
      this.prompt.hidden = true;
      if (this.partingTimer !== null) return; // saying goodbye: the mouse looks freely again
      const n = snap.npcs.find((x) => x.id === this.partner);
      if (!n) return;
      const def = this.defs.get(n.id);
      const head = n.pos.y + (def?.look.height ?? 1.7) * (SEATED.has(n.activity) ? SEATED_SHARE : 0.92);
      const dx = n.pos.x - eye.x, dz = n.pos.z - eye.z;
      const yaw = Math.atan2(-dx, -dz);
      const pitch = Math.atan2(head - eye.y, Math.hypot(dx, dz));
      const k = 1 - Math.exp(-TURN_RATE * dt);
      const dyaw = Math.atan2(Math.sin(yaw - this.host.look.yaw), Math.cos(yaw - this.host.look.yaw));
      this.host.look.yaw += dyaw * k;
      this.host.look.pitch += (pitch - this.host.look.pitch) * k;
      return;
    }
    this.target = null;
    if (canTarget) {
      const p = snap.player.pos;
      const capsules: TargetCapsule[] = [];
      for (const n of snap.npcs) {
        const def = this.defs.get(n.id);
        if (!def?.dialogue || !n.present || n.activity === 'sleep') continue;
        if (Math.hypot(n.pos.x - p.x, n.pos.z - p.z) > INTERACT_RANGE) continue;
        const h = def.look.height * (SEATED.has(n.activity) ? SEATED_SHARE : 1);
        capsules.push({ id: n.id, base: n.pos, height: h, radius: 0.4 });
      }
      this.target = pickTarget(eye, dir, capsules, INTERACT_RANGE + 1)?.id ?? null;
    }
    this.prompt.hidden = this.target === null;
    if (this.target) this.prompt.textContent = `E: Talk to ${this.defs.get(this.target)?.name ?? this.target}`;
  }

  private open(npc: string): void {
    const def = this.defs.get(npc);
    const json = def?.dialogue ? this.host.registry.compiledDialogue.get(def.dialogue) : undefined;
    if (!def || !json) {
      this.host.sink.push({ type: 'endDialogue' });
      return;
    }
    this.partner = npc;
    this.runner = new InkRunner(json, npc, this.gameView(), (cmd) => this.host.sink.push(cmd));
    this.host.setAudioFocus(npc);
    this.host.releaseMouse();
    this.ui.start();
    this.ui.show(this.runner.next(), (id) => this.nameOf(id));
  }

  private choose(index: number): void {
    if (!this.runner || this.partingTimer !== null) return;
    const text = this.lastChoices[index];
    const step = this.runner.choose(index);
    if (text) this.ui.said(text);
    if (step.ended && step.lines.length === 0) {
      // A reply the NPC doesn't answer is the player's goodbye (owner request): show it a
      // moment, then leave. The mouse is taken back now, while this click/key counts.
      this.ui.parting();
      this.host.lookAgain();
      this.partingTimer = setTimeout(() => {
        this.partingTimer = null;
        if (!this.partner) return;
        this.host.sink.push({ type: 'endDialogue' });
        this.close();
      }, PARTING_MS);
      return;
    }
    this.ui.show(step, (id) => this.nameOf(id));
  }

  private get lastChoices(): string[] {
    return [...this.ui.el.querySelectorAll('.dialogue-choices button')].map((b) => (b.textContent ?? '').replace(/^\d+\.\s*/, ''));
  }

  /** The player leaves (E, Enter, Leave: a key press or click, so the mouse can be taken back). */
  private leave(): void {
    if (!this.partner) return;
    this.host.sink.push({ type: 'endDialogue' });
    this.close();
    this.host.lookAgain();
  }

  private close(): void {
    if (this.partingTimer !== null) {
      clearTimeout(this.partingTimer);
      this.partingTimer = null;
    }
    if (!this.partner) return;
    this.partner = null;
    this.runner = null;
    this.ui.hide();
    this.host.setAudioFocus(null);
  }

  private nameOf(id: string): string {
    return this.defs.get(id)?.name ?? id;
  }

  private gameView(): InkGameView {
    const snap = () => this.host.snapshot();
    return {
      questState: () => 'none', // quests arrive with M9
      hasItem: () => false, // items arrive with M9
      flag: (id) => snap().flags.includes(id),
      hour: () => Math.floor((((snap().festivalTime % 86400) + 86400) % 86400) / 3600),
      isNight: () => sunPosition(snap().festivalTime).elevation < -6,
      currentAct: () => {
        const st = snap().stage;
        return st.phase === 'act' && st.act ? (this.host.registry.actName(st.act) ?? '') : '';
      },
      npcName: (id) => this.nameOf(id),
    };
  }
}
