import type { EventSourceMessage } from '@microsoft/fetch-event-source';

/**
 * State of a streaming SSE connection.
 */
export type StreamState = 'idle' | 'opening' | 'streaming' | 'done' | 'error' | 'aborted';

/**
 * Callback invoked for each SSE `message:` event.
 * The raw `event` object is also available for advanced use (id, retry, etc.).
 */
export type SSEMessageHandler<T = string> = (data: T, event: EventSourceMessage) => void;

/**
 * Options for the imperative `streamRequest` helper.
 *
 * @template TBody  request body shape (any JSON-serializable value)
 * @template TMessage  parsed message type that `onMessage` receives
 */
export interface StreamRequestOptions<TBody = unknown, TMessage = string> {
  /** Fully qualified URL or a path your code resolves with a base URL. */
  url: string;

  /** Defaults to `POST`. The original `EventSource` only supports GET; this wrapper supports both. */
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

  /** Additional headers. `Content-Type: application/json` and `Accept: text/event-stream` are added automatically. */
  headers?: Record<string, string>;

  /** Request body. Serialized with `JSON.stringify` if it's not already a string. */
  body?: TBody;

  /** AbortSignal — pass an external controller for cancellation. */
  signal?: AbortSignal;

  /**
   * Parse each `event.data` payload before handing it to `onMessage`.
   *
   * - `'text'` (default): pass raw string
   * - `'json'`: `JSON.parse` each chunk (errors swallowed and logged)
   * - `(raw) => T`: custom parser
   */
  parser?: 'text' | 'json' | ((raw: string) => TMessage);

  /** Called once when the connection is successfully established. */
  onOpen?: (response: Response) => void;

  /** Called for every SSE `message:` event. */
  onMessage: SSEMessageHandler<TMessage>;

  /** Called when the server sends a `done` event or closes the stream. */
  onDone?: () => void;

  /**
   * Called on any error. If you throw inside this handler, the EventSource
   * retry logic is suppressed (the connection is closed for good). If you
   * return without throwing, the underlying library may attempt to retry.
   */
  onError?: (error: unknown) => void;

  /** Called when the stream is intentionally aborted via `AbortController`. */
  onAbort?: () => void;
}

/**
 * Options for the `useSSEStream` React hook.
 */
export interface UseSSEStreamOptions<TBody = unknown, TMessage = string>
  extends Omit<StreamRequestOptions<TBody, TMessage>, 'url' | 'body' | 'signal' | 'onMessage'> {
  /**
   * If provided, each successfully parsed message is appended to the
   * internal `messages` array. You can also set this to `false` to skip
   * buffering (useful when streams are very long).
   *
   * Defaults to `true`.
   */
  bufferMessages?: boolean;

  /**
   * Custom message accumulator. By default, messages are pushed into an array.
   * Override this for "concatenate into single string" or other strategies.
   *
   * @example
   * // Accumulate into a single string
   * accumulate: (prev: string, chunk: string) => prev + chunk
   */
  accumulate?: (prev: TMessage[], next: TMessage) => TMessage[];
}

/**
 * Value returned by the `useSSEStream` hook.
 */
export interface UseSSEStreamReturn<TBody = unknown, TMessage = string> {
  /** Current state of the stream. */
  state: StreamState;

  /** Buffered messages received so far (cleared each time `start` is called). */
  messages: TMessage[];

  /** The most recent error, if any. */
  error: unknown | null;

  /** `true` if `state === 'opening' || 'streaming'`. */
  isStreaming: boolean;

  /**
   * Start a new stream. Aborts any in-flight stream first.
   *
   * @param url   the endpoint to hit
   * @param body  request payload (will be JSON.stringify-ed)
   */
  start: (url: string, body?: TBody) => Promise<void>;

  /** Manually cancel an in-flight stream. Safe to call when idle. */
  stop: () => void;

  /** Reset all internal state (`messages`, `error`, `state` to `'idle'`). */
  reset: () => void;
}
