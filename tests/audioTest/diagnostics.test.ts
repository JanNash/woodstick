import { expect, it } from 'vitest';
import { diagnosticsText } from '../../src/audioTest/diagnostics.ts';

it('lists the device and what was heard from where', () => {
  const text = diagnosticsText({
    browser: 'X/1', maxChannelCount: 8, channelCount: 6, sampleRate: 48000, layout: 'Surround 5.1',
    heard: [{ channel: 0, label: 'Front left', answer: 'Front left' }, { channel: 2, label: 'Centre', answer: 'nowhere' }, { channel: 3, label: 'Subwoofer', answer: '' }],
  });
  expect(text).toContain('maxChannelCount): 8');
  expect(text).toContain('0. Front left: correct');
  expect(text).toContain('2. Centre: heard from nowhere');
  expect(text).toContain('3. Subwoofer: not answered');
});
