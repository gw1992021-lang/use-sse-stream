/**
 * Minimal Chat UI demonstrating useSSEStream with an LLM-style POST endpoint.
 */
import { useState } from 'react';
import { useSSEStream } from '../src';

interface ChatRequest {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}

interface Chunk {
  delta: string;
  done?: boolean;
}

export function Chat({ apiUrl, token }: { apiUrl: string; token: string }) {
  const [input, setInput] = useState('');

  const { messages, isStreaming, start, stop, reset, error } = useSSEStream<
    ChatRequest,
    Chunk
  >({
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    parser: 'json',
  });

  const fullText = messages.map((m) => m.delta).join('');

  const send = () => {
    if (!input.trim()) return;
    start(apiUrl, { messages: [{ role: 'user', content: input }] });
  };

  return (
    <div style={{ maxWidth: 600, margin: '0 auto', padding: 16 }}>
      <h2>Chat</h2>
      <textarea
        value={input}
        onChange={(e) => setInput(e.target.value)}
        rows={3}
        style={{ width: '100%' }}
        placeholder="Ask me anything"
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button onClick={send} disabled={isStreaming || !input.trim()}>
          {isStreaming ? 'Streaming…' : 'Send'}
        </button>
        <button onClick={stop} disabled={!isStreaming}>Stop</button>
        <button onClick={reset}>Clear</button>
      </div>
      {error ? (
        <p style={{ color: 'crimson', marginTop: 12 }}>Error: {String(error)}</p>
      ) : null}
      <pre
        style={{
          marginTop: 16,
          padding: 12,
          background: '#f7f7f7',
          minHeight: 200,
          whiteSpace: 'pre-wrap',
        }}
      >
        {fullText || (isStreaming ? '…' : '(no response yet)')}
      </pre>
    </div>
  );
}
