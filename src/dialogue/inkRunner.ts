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

/**
 * One Ink tag → Commands. `speaker` is presentation only. Unknown tags are reported
 * (validation catches them).
 */
export function tagCommands(tag: string): { commands: Command[]; unknown?: string } {
  const m = /^\s*([a-z_]+)\s*:\s*(.*?)\s*$/.exec(tag);
  if (!m) return { commands: [], unknown: tag };
  const [, key, value] = m as unknown as [string, string, string];
  if (key === 'speaker') return { commands: [] };
  if (key === 'flag' && value) return { commands: [{ type: 'setFlag', flag: value }] };
  if (key === 'give' && value) return { commands: [{ type: 'giveItem', item: value }] };
  if (key === 'take' && value) return { commands: [{ type: 'takeItem', item: value }] };
  const start = key === 'quest' ? /^start\s+(\S+)$/.exec(value) : null;
  if (start) return { commands: [{ type: 'startQuest', quest: start[1]! }] };
  return { commands: [], unknown: tag };
}

export class InkRunner {
  private readonly story: Story;
  private readonly partner: string;
  private readonly emit: (cmd: Command) => void;
  readonly unknownTags: string[] = [];
  /** Tags of the choice just taken, already applied. */
  private choiceTags: string[] = [];
  /** What this conversation has written (read before the snapshot, which lags a tick). */
  private readonly flagsSet = new Set<string>();
  private readonly questsStarted = new Set<string>();
  /** Holds even if the sim rejects the command: that only happens if Ink and the snapshot already disagreed, and it ends with the conversation. */
  private readonly itemsMoved = new Map<string, boolean>();

  constructor(compiledJson: string, partner: string, view: InkGameView, emit: (cmd: Command) => void) {
    this.story = new Story(compiledJson);
    this.partner = partner;
    this.emit = emit;
    const s = this.story;
    // Lookahead-safe: these only read state.
    // The story's own writes count at once: their commands only reach the sim on the next
    // tick (review 6).
    s.BindExternalFunction('quest_state', (id: string) => {
      const state = view.questState(id);
      return state === 'not_started' && this.questsStarted.has(id) ? 'active' : state;
    }, true);
    s.BindExternalFunction('has_item', (id: string) => this.itemsMoved.get(id) ?? view.hasItem(id), true);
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
      else if (c.type === 'startQuest') this.questsStarted.add(c.quest);
      else if (c.type === 'giveItem') this.itemsMoved.set(c.item, true);
      else if (c.type === 'takeItem') this.itemsMoved.set(c.item, false);
      this.emit(c);
    }
    if (r.unknown) this.unknownTags.push(r.unknown);
  }
}
