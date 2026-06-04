import { Provider } from './types';

export interface SSEParseResult {
  events: string[]; // 每个元素是 "data:" 之后的负载字符串
  rest: string;     // 不完整的尾行,留到下一个 chunk
}

export function parseSSE(chunk: string, buffer: string): SSEParseResult {
  const combined = buffer + chunk;
  const lines = combined.split('\n');
  const rest = lines.pop() ?? '';
  const events: string[] = [];
  for (const line of lines) {
    const trimmed = line.trimEnd();
    if (trimmed.startsWith('data:')) {
      events.push(trimmed.slice('data:'.length).trim());
    }
  }
  return { events, rest };
}

export function extractDelta(provider: Provider, data: string): string | null {
  if (data === '' || data === '[DONE]') return null;
  let json: any;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  if (provider === 'claude') {
    if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
      return json.delta.text ?? null;
    }
    return null;
  }
  // openai / compatible
  return json.choices?.[0]?.delta?.content ?? null;
}
