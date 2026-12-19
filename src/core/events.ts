/**
 * Event queue: the sim pushes events during ticks; presentation drains them once per
 * frame, so events from several ticks in one frame are all delivered exactly once.
 */
export class EventQueue<E> {
  private items: E[] = [];

  push(event: E): void {
    this.items.push(event);
  }

  drain(): E[] {
    const out = this.items;
    this.items = [];
    return out;
  }

  get size(): number {
    return this.items.length;
  }
}
