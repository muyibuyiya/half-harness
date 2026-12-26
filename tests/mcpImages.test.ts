import { describe, expect, it } from 'vitest';
import { parseMcpResult, withToolObservations } from '../electron/core/mcpImages';
const data =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const image = { type: 'image', mimeType: 'image/png', data };
const result = { content: [{ type: 'text', text: 'window' }, image] };
describe('MCP tool images', () => {
  it('requires opt-in and keeps binary data out of text and errors', () => {
    const hidden = parseMcpResult(result, false);
    expect(hidden.images).toBeUndefined();
    expect(hidden.output).toContain('window');
    expect(hidden.output).not.toContain(data);
    expect(() => parseMcpResult({ ...result, isError: true }, true)).toThrow(
      'window\n[MCP 图片未发送]',
    );
    expect(
      parseMcpResult({ content: [{ type: 'resource', resource: { blob: data } }] }, true).output,
    ).not.toContain(data);
  });
  it('checks the format, count and size budget', () => {
    expect(parseMcpResult({ content: Array(5).fill(image) }, true).images).toHaveLength(4);
    for (const bad of [
      { ...image, data: 'bad' },
      { ...image, mimeType: 'image/jpeg' },
      { ...image, data: data.repeat(70000) },
    ]) {
      expect(parseMcpResult({ content: [bad] }, true).images).toBeUndefined();
    }
  });
  it('keeps tool responses together and forwards vision only on the next inference', () => {
    const { images, output } = parseMcpResult(result, true);
    const first = { role: 'tool' as const, toolCallId: 'one', images, content: output };
    const second = { role: 'tool' as const, toolCallId: 'two', content: 'done' };
    const messages = withToolObservations([first, second]);
    expect(messages.slice(0, 2)).toEqual([first, second]);
    expect(messages[2].images?.[0].dataUrl).toBe('data:image/png;base64,' + data);
    expect(
      withToolObservations([first, { role: 'assistant', content: 'ok' }, second]),
    ).toHaveLength(3);
  });
});

import { vi } from 'vitest';
import { runOpenAiChatTurn } from '../electron/core/providers/openai';
import { runOpenAiResponsesTurn } from '../electron/core/providers/openaiResponses';
import { runAnthropicTurn } from '../electron/core/providers/anthropic';
for (const [protocol, run] of [
  ['openai-chat', runOpenAiChatTurn],
  ['openai-responses', runOpenAiResponsesTurn],
  ['anthropic', runAnthropicTurn],
] as const) {
  it('serializes one visual observation in the ' + protocol + ' request', async () => {
    const { images, output } = parseMcpResult(result, true);
    let body = '';
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      body = String(init.body);
      return new Response('stop', { status: 401 });
    });
    try {
      await expect(
        run({
          endpoint: {
            id: 'mock',
            name: 'mock',
            apiKey: 'fixture',
            protocol,
            baseUrl: 'https://mock.invalid/v1',
            maxTokens: 1024,
            models: [],
            enabled: true,
          },
          model: 'vision',
          reasoningEffort: 'off',
          systemPrompt: 'fixture',
          tools: [],
          onTextDelta: () => {},
          signal: new AbortController().signal,
          messages: [
            { role: 'user', content: 'inspect' },
            { role: 'assistant', content: '', toolCalls: [{ id: 'id1', name: 'test', args: {} }] },
            { role: 'tool', content: output, toolCallId: 'id1', images },
          ],
        }),
      ).rejects.toThrow();
      expect(body.split(data)).toHaveLength(2);
      const json = JSON.parse(body);
      if (protocol === 'anthropic')
        expect(json.messages.at(-1).content[0].content[1].source.data).toBe(data);
      else if (protocol === 'openai-chat')
        expect(json.messages.at(-1).content[1].image_url.url).toContain(data);
      else expect(json.input.at(-1).content[1].image_url).toContain(data);
    } finally {
      vi.unstubAllGlobals();
    }
  });
}
