import { fetchEventSource, EventStreamContentType } from '@microsoft/fetch-event-source';
import type { StreamRequestOptions } from './types';

/**
 * Thrown when the response status is non-2xx or `Content-Type` is not `text/event-stream`.
 */
export class StreamConnectionError extends Error {
  readonly status: number;
  readonly statusText: string;
  constructor(message: string, status: number, statusText: string) {
    super(message);
    this.name = 'StreamConnectionError';
    this.status = status;
    this.statusText = statusText;
  }
}

/**
 * Thrown when `parser: 'json'` cannot parse a chunk.
 * The original raw chunk is preserved on `.raw`.
 */
export class StreamParseError extends Error {
  readonly raw: string;
  constructor(message: string, raw: string) {
    super(message);
    this.name = 'StreamParseError';
    this.raw = raw;
  }
}

/**
 * Imperative SSE request helper built on `@microsoft/fetch-event-source`.
 *
 * Why not use the native `EventSource`?
 *
 * - Native `EventSource` only supports `GET`, but most LLM/AI streaming endpoints
 *   require `POST` with a JSON body and an `Authorization` header.
 * - This wrapper supports any HTTP method, custom headers, JSON bodies, and
 *   provides a typed parser for the streamed payload.
 *
 * @example
 * await streamRequest({
 *   url: 'https://api.example.com/chat',
 *   method: 'POST',
 *   headers: { Authorization: `Bearer ${token}` },
 *   body: { messages: [{ role: 'user', content: 'Hi' }] },
 *   parser: 'json',
 *   onMessage: (data) => console.log(data),
 *   onDone: () => console.log('done'),
 * });
 */
export async function streamRequest<TBody = unknown, TMessage = string>(
  options: StreamRequestOptions<TBody, TMessage>
): Promise<void> {
  const {
    url,
    method = 'POST',
    headers = {},
    body,
    signal,
    parser = 'text',
    onOpen,
    onMessage,
    onDone,
    onError,
    onAbort,
  } = options;

  const parse = (raw: string): TMessage => {
    if (parser === 'text') return raw as unknown as TMessage;
    if (parser === 'json') {
      try {
        return JSON.parse(raw) as TMessage;
      } catch {
        throw new StreamParseError('Failed to JSON.parse SSE chunk', raw);
      }
    }
    return parser(raw);
  };

  const finalBody =
    body === undefined
      ? undefined
      : typeof body === 'string'
        ? body
        : JSON.stringify(body);

  try {
    await fetchEventSource(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...headers,
      },
      body: finalBody,
      signal,
      // Keep the connection alive when the tab is in the background
      openWhenHidden: true,

      async onopen(response) {
        if (!response.ok) {
          throw new StreamConnectionError(
            `HTTP ${response.status} ${response.statusText}`,
            response.status,
            response.statusText
          );
        }
        const contentType = response.headers.get('content-type') ?? '';
        if (!contentType.includes(EventStreamContentType)) {
          throw new StreamConnectionError(
            `Unexpected Content-Type: ${contentType || 'unknown'}`,
            response.status,
            response.statusText
          );
        }
        onOpen?.(response);
      },

      onmessage(event) {
        // The server can signal end-of-stream with a named `done` event
        if (event.event === 'done') {
          onDone?.();
          return;
        }
        try {
          const parsed = parse(event.data);
          onMessage(parsed, event);
        } catch (err) {
          // Parser errors flow through onError but do not kill the stream
          onError?.(err);
        }
      },

      onclose() {
        onDone?.();
      },

      onerror(err) {
        if (err instanceof Error && err.name === 'AbortError') {
          onAbort?.();
          throw err; // suppress retry
        }
        onError?.(err);
        throw err; // suppress retry — let the caller decide whether to reconnect
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      // Already reported via onAbort
      return;
    }
    // Non-abort errors have already gone through onError; rethrow so callers
    // who `await` the request can observe failure.
    throw err;
  }
}
