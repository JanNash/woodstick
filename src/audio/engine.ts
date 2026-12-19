/** M0: owns the AudioContext. Buses and sources arrive in M4. */
export class AudioEngine {
  private context: AudioContext | null = null;

  get ctx(): AudioContext | null {
    return this.context;
  }

  /** Must be called from a user gesture: creates (first time) and resumes the context. */
  async start(): Promise<void> {
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: 'interactive' });
      // Safari may suspend the context when the tab is backgrounded.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.context?.resume();
      });
    }
    if (this.context.state !== 'running') await this.context.resume();
  }
}
