# use-sse-stream

> React hook for consuming **Server-Sent Events with POST + custom headers** — built for LLM/AI streaming endpoints that the native `EventSource` cannot reach.

[![npm](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/types-included-blue.svg)](./src/index.ts)
[![React](https://img.shields.io/badge/react-%3E%3D17-blue.svg)](#)

## Why?

The browser's native `EventSource` is great for a handful of legacy use-cases, but every modern AI streaming API (OpenAI, Anthropic, in-house LLM gateways) requires:

- ✅ `POST` instead of `GET` (prompts are too large for the query string)
- ✅ `Authorization: Bearer …` headers
- ✅ A JSON request body
- ✅ Abort support (user clicks "stop generating")

None of which native `EventSource` supports. This hook wraps [`@microsoft/fetch-event-source`](https://github.com/Azure/fetch-event-source) and adds:

- 🧠 React state (`idle / opening / streaming / done / error / aborted`)
- 📦 Configurable message buffering (`messages` array, or custom accumulator)
- ✋ One-line abort (`stop()`)
- 🔁 Automatic cancel on `start()` re-invocation and on component unmount
- 🛡️ Typed payload parser (`'text'` | `'json'` | custom function)

> Originally extracted from a production document-AI product (smart writing & document review). Battle-tested across hundreds of government & enterprise users.

## Install

```bash
npm install use-sse-stream
# or
pnpm add use-sse-stream
# or
yarn add use-sse-stream
```

Peer dependency: `react >= 17`. Internal dependency: `@microsoft/fetch-event-source ^2`.

## Quick Start (React Hook)

```tsx
import { useSSEStream } from 'use-sse-stream';

interface ChatMessage { role: 'user' | 'assistant'; content: string; }
interface Chunk { text: string; done?: boolean; }

function Chat() {
  const { messages, isStreaming, start, stop, reset, error } = useSSEStream<
    { messages: ChatMessage[] },   // body type
    Chunk                           // parsed message type
  >({
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    parser: 'json',
  });

  const send = () =>
    start('https://api.example.com/chat', {
      messages: [{ role: 'user', content: 'Hello' }],
    });

  const text = messages.map((m) => m.text).join('');

  return (
    <div>
      <button onClick={send} disabled={isStreaming}>Send</button>
      <button onClick={stop} disabled={!isStreaming}>Stop</button>
      <button onClick={reset}>Clear</button>
      {error ? <p style={{ color: 'red' }}>{String(error)}</p> : null}
      <pre>{text}</pre>
    </div>
  );
}
```

## Quick Start (Imperative)

For non-React contexts (Node tools, vanilla JS, etc.):

```ts
import { streamRequest } from 'use-sse-stream';

await streamRequest({
  url: 'https://api.example.com/chat',
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: { messages: [{ role: 'user', content: 'Hi' }] },
  parser: 'json',
  onMessage: (chunk) => process.stdout.write(chunk.text),
  onDone:    () => console.log('\n[done]'),
  onError:   (err) => console.error(err),
});
```

## API

### `useSSEStream(options?)`

```ts
const {
  state,        // 'idle' | 'opening' | 'streaming' | 'done' | 'error' | 'aborted'
  messages,     // accumulated messages
  error,        // last error
  isStreaming,  // state === 'opening' || 'streaming'
  start,        // (url, body?) => Promise<void>
  stop,         // () => void
  reset,        // () => void
} = useSSEStream(options);
```

### Options

| Option | Type | Default | Description |
|---|---|---|---|
| `method` | `'GET' \| 'POST' \| ...` | `'POST'` | HTTP method |
| `headers` | `Record<string, string>` | `{}` | Extra headers — `Content-Type: application/json` and `Accept: text/event-stream` are always added |
| `parser` | `'text' \| 'json' \| (raw) => T` | `'text'` | Parse each `event.data` chunk |
| `bufferMessages` | `boolean` | `true` | Append messages to the `messages` array |
| `accumulate` | `(prev, next) => prev'` | `[...prev, next]` | Custom accumulator (see below) |
| `onOpen` | `(response: Response) => void` | — | Connection established |
| `onDone` | `() => void` | — | Stream ended (server sent `done` event or closed) |
| `onError` | `(err: unknown) => void` | — | Any error |
| `onAbort` | `() => void` | — | `stop()` was called |

### `streamRequest(options)`

Imperative counterpart. Same options as above, plus required `url`, optional `body`, and a required `onMessage(data, event)` callback.

Throws `StreamConnectionError` for non-2xx responses or wrong `Content-Type`.
Throws `StreamParseError` when `parser: 'json'` fails on a chunk.

## Recipes

### Concatenate chunks into a single string

```ts
const { messages } = useSSEStream<unknown, string>({
  parser: 'text',
  accumulate: (prev, next) => [prev.join('') + next], // single-element array
});

const text = messages[0] ?? '';
```

### Skip buffering for very long streams (memory-sensitive)

```ts
const { start } = useSSEStream({
  bufferMessages: false,
  onMessage: undefined,  // not exposed at hook level; use `streamRequest` directly if you need per-chunk callbacks
});
```

For per-chunk callbacks, drop down to `streamRequest`:

```ts
useEffect(() => {
  const ctrl = new AbortController();
  streamRequest({
    url, body, parser: 'json', signal: ctrl.signal,
    onMessage: (chunk) => doSomething(chunk),
  });
  return () => ctrl.abort();
}, []);
```

### Add a refresh-token flow

```ts
const start401SafeStream = async (url: string, body: Body) => {
  try {
    await start(url, body);
  } catch (e) {
    if ((e as any).status === 401) {
      const newToken = await refreshToken();
      // re-invoke with the new token (headers from options.ref are picked up)
      await start(url, body);
    } else {
      throw e;
    }
  }
};
```

## Comparison

| | Native `EventSource` | This hook |
|---|---|---|
| HTTP method | `GET` only | Any |
| Custom headers | ❌ | ✅ |
| JSON body | ❌ | ✅ |
| Abort | reset via close() | `AbortController` |
| Auto-reconnect | ✅ (uncontrolled) | Controlled (errors stop the stream by default) |
| Background tab | suspended | configurable (`openWhenHidden: true` by default) |
| React state | DIY | built-in |

## Server-side hint

Your server should:

```
Content-Type: text/event-stream
Cache-Control: no-cache
Connection: keep-alive
```

And emit lines like:

```
data: {"text": "Hello"}

data: {"text": " world"}

event: done
data: {}

```

## License

MIT © Guo Chaojie

---

If this saved you a debug session on streaming AI responses, a ⭐ is appreciated.
