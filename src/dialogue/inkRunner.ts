import { Story } from 'inkjs';
import type { Command } from '../sim/commands.ts';

/**
 * Runs one NPC's compiled Ink story (plan §5): Ink only reads game state, through the
 * EXTERNAL functions below, and changes it only through tags, which become Commands.
 * Pure (no DOM), so it is unit-tested in Node.
 */

/** Read-only game state for Ink's EXTERNAL functions (inkCompiler.ts INK_EXTERNALS). */
export interface InkGameView {
  questState(id: string): string;
  hasItem(id: string): boolean;
  flag(id: string): boolean;
  /** Festival hour 0–23. */
  hour(): number;
  isNight(): boolean;
  /** Display name of the act on stage, or "" between acts. */
  currentAct(): string;
  npcName(id: string): string;
}

export interface DialogueLine {
  text: string;
  /** NPC id from `# speaker:`; untagged lines belong to the conversation partner. */
  speaker: string;
}

export interface DialogueStep {
  lines: DialogueLine[];
  /** Choice texts, in order; empty when the story has ended or only continues. */
  choices: string[];
  ended: boolean;
}

/** Tags handled by M9 (quests and items): accepted, passed on unhandled for now. */
const LATER_TAGS = new Set(['quest', 'give', 'take']);

/**
 * One Ink tag → Commands. `speaker` is presentation only. `flag: f` sets a flag; quest
 * and item tags arrive with M9. Unknown tags are reported (validation catches them).
 */
export function tagCommands(tag: string): { commands: Command[]; unknown?: string; later?: string } {
  const m = /^\s*([a-z_]+)\s*:\s*(.*?)\s*$/.exec(tag);
  if (!m) return { commands: [], unknown: tag };
  const [, key, value] = m as unknown as [string, string, string];
  if (key === 'speaker') return { commands: [] };
  if (key === 'flag' && value) return { commands: [{ type: 'setFlag', flag: value }] };
  if (LATER_TAGS.has(key)) return { commands: [], later: tag };
  return { commands: [], unknown: tag };
}

export class InkRunner {
  private readonly story: Story;
  private readonly partner: string;
  private readonly emit: (cmd: Command) => void;
  /** Tags seen that only M9 handles (for the debug log). */
  readonly deferred: string[] = [];
  readonly unknownTags: string[] = [];
  /** Tags of the choice just taken, already applied. */
  private choiceTags: string[] = [];
  /** Flags this conversation has set (read before the snapshot, which lags a tick). */
  private readonly flagsSet = new Set<string>();

  constructor(compiledJson: string, partner: string, view: InkGameView, emit: (cmd: Command) => void) {
    this.story = new Story(compiledJson);
    this.partner = partner;
    this.emit = emit;
    const s = this.story;
    // Lookahead-safe: these only read state.
    s.BindExternalFunction('quest_state', (id: string) => view.questState(id), true);
    s.BindExternalFunction('has_item', (id: string) => view.hasItem(id), true);
    // Its own writes count at once: their commands only reach the sim on the next tick (review 6).
    s.BindExternalFunction('flag', (id: string) => this.flagsSet.has(id) || view.flag(id), true);
    s.BindExternalFunction('hour', () => view.hour(), true);
    s.BindExternalFunction('is_night', () => view.isNight(), true);
    s.BindExternalFunction('current_act', () => view.currentAct(), true);
    s.BindExternalFunction('npc_name', (id: string) => view.npcName(id), true);
    s.ChoosePathString('start');
  }

  /** Run until the next choice or the end, collecting lines and applying their tags. */
  next(): DialogueStep {
    const s = this.story;
    const lines: DialogueLine[] = [];
    while (s.canContinue) {
      const text = (s.Continue() ?? '').trim();
      let speaker = this.partner;
      const fromChoice = this.choiceTags;
      this.choiceTags = [];
      for (const tag of s.currentTags ?? []) {
        const sp = /^\s*speaker\s*:\s*(\S+)/.exec(tag);
        if (sp) speaker = sp[1]!;
        // A choice without [brackets] repeats its tags on the line it prints: applied already.
        const k = fromChoice.indexOf(tag);
        if (k >= 0) fromChoice.splice(k, 1);
        else this.applyTag(tag);
      }
      if (text) lines.push({ text, speaker });
    }
    const choices = s.currentChoices.map((c) => c.text);
    return { lines, choices, ended: choices.length === 0 };
  }

  /** Pick a choice (0-based) and run on. Tags inside the choice's [brackets] apply now. */
  choose(index: number): DialogueStep {
    this.choiceTags = [...(this.story.currentChoices[index]?.tags ?? [])];
    for (const tag of this.choiceTags) this.applyTag(tag);
    this.story.ChooseChoiceIndex(index);
    return this.next();
  }

  private applyTag(tag: string): void {
    const r = tagCommands(tag);
    for (const c of r.commands) {
      if (c.type === 'setFlag') this.flagsSet.add(c.flag);
      this.emit(c);
    }
    if (r.later) this.deferred.push(r.later);
    if (r.unknown) this.unknownTags.push(r.unknown);
  }
}
