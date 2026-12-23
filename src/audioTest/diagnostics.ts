/** The text block testers send back (plan M10). Pure. */
export interface Diagnostics {
  browser: string;
  maxChannelCount: number;
  channelCount: number;
  sampleRate: number;
  layout: string;
  /** Per played label, the speaker the tester heard; '' = not answered. */
  heard: readonly { label: string; channel: number; answer: string }[];
}

export function diagnosticsText(d: Diagnostics): string {
  return [
    'Woodstick speaker test',
    `Browser: ${d.browser}`,
    `Device channels (maxChannelCount): ${d.maxChannelCount}`,
    `Channels in use: ${d.channelCount}`,
    `Sample rate: ${d.sampleRate} Hz`,
    `Layout tested: ${d.layout}`,
    ...d.heard.map((h) => `${h.channel}. ${h.label}: ${h.answer === '' ? 'not answered' : h.answer === h.label ? 'correct' : `heard from ${h.answer}`}`),
  ].join('\n');
}
