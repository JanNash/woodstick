import type { ContentRegistry } from '../content/registry.ts';
import type { Npc as NpcDef } from '../content/schemas/npc.ts';
import { DialogueUi } from '../dialogue/dialogueUi.ts';
import { InkRunner, type InkGameView } from '../dialogue/inkRunner.ts';
import { pickTarget, type TargetCapsule, type V3 } from '../dialogue/targeting.ts';
import type { CommandSink } from '../sim/commands.ts';
import { INTERACT_RANGE } from '../sim/sim.ts';
import { questState } from '../sim/systems/quests.ts';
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
/** Items on the ground are small; the look-at capsule around them is generous. */
const PICKUP_HEIGHT = 0.6;
const PICKUP_RADIUS = 0.35;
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
  private readonly itemNames = new Map<string, string>();
  /** Under the crosshair: an NPC to talk to, or an item to pick up (its spawn id). */
  private target: { kind: 'npc' | 'pickup'; id: string } | null = null;
  /** Pending close after the player's parting words. */
  private partingTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: ConversationHost) {
    this.host = host;
    for (const n of host.registry.npcs) this.defs.set(n.id, n);
    for (const i of host.registry.items) this.itemNames.set(i.id, i.name);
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

  /** E: talk to whoever, or pick up whatever, is under the crosshair. */
  interact(): void {
    if (this.partner || !this.target) return;
    this.host.sink.push(this.target.kind === 'npc' ? { type: 'interact', target: this.target.id } : { type: 'pickUp', spawn: this.target.id });
  }

  handle(e: SimEvent): void {
    if (e.type === 'dialogueStarted') this.open(e.npc);
    else if (e.type === 'dialogueEnded' && e.npc === this.partner) {
      // The sim ended it (teleport, walked apart, the NPC left).
      this.close();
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
      const npc = pickTarget(eye, dir, capsules, INTERACT_RANGE + 1);
      const items = snap.pickups
        .filter((k) => Math.hypot(k.pos.x - p.x, k.pos.z - p.z) <= INTERACT_RANGE)
        .map((k) => ({ id: k.id, base: k.pos, height: PICKUP_HEIGHT, radius: PICKUP_RADIUS }));
      const item = pickTarget(eye, dir, items, INTERACT_RANGE + 1);
      if (item && (!npc || item.distance < npc.distance)) this.target = { kind: 'pickup', id: item.id };
      else if (npc) this.target = { kind: 'npc', id: npc.id };
    }
    this.prompt.hidden = this.target === null;
    const t = this.target;
    if (t?.kind === 'npc') this.prompt.textContent = `E: Talk to ${this.nameOf(t.id)}`;
    else if (t) {
      const item = snap.pickups.find((k) => k.id === t.id)!.item;
      this.prompt.textContent = `E: Pick up ${this.itemNames.get(item) ?? item}`;
    }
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
    // If the mouse is free now, say so; a click looks again (also after Esc in the parting pause).
    this.host.mouseReleased();
  }

  private nameOf(id: string): string {
    return this.defs.get(id)?.name ?? id;
  }

  private gameView(): InkGameView {
    const snap = () => this.host.snapshot();
    return {
      questState: (id) => questState(snap().quests, id),
      hasItem: (id) => snap().items.includes(id),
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
