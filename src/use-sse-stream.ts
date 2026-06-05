import { useCallback, useEffect, useRef, useState } from 'react';
import { streamRequest } from './stream-request';
import type {
  StreamState,
  UseSSEStreamOptions,
  UseSSEStreamReturn,
} from './types';

/**
 * React hook for consuming Server-Sent Events with `POST` + headers support.
 *
 * Internally wraps `streamRequest` (built on `@microsoft/fetch-event-source`),
 * adding:
 *  - state management (`idle / opening / streaming / done / error / aborted`)
 *  - buffered messages array (configurable via `accumulate`)
 *  - automatic cancel on `start` re-invocation and on unmount
 *
 * @example
 * function Chat() {
 *   const { messages, isStreaming, start, stop } = useSSEStream<
 *     { messages: Array<{ role: string; content: string }> },
 *     { text: string }
 *   >({
 *     method: 'POST',
 *     headers: { Authorization: `Bearer ${token}` },
 *     parser: 'json',
 *   });
 *
 *   return (
 *     <>
 *       <button onClick={() => start('/api/chat', { messages: [...] })}>send</button>
 *       <button onClick={stop} disabled={!isStreaming}>stop</button>
 *       <pre>{messages.map((m) => m.text).join('')}</pre>
 *     </>
 *   );
 * }
 */
export function useSSEStream<TBody = unknown, TMessage = string>(
  options: UseSSEStreamOptions<TBody, TMessage> = {}
): UseSSEStreamReturn<TBody, TMessage> {
  const {
    bufferMessages = true,
    accumulate = (prev: TMessage[], next: TMessage) => [...prev, next],
    ...streamOptions
  } = options;

  const [state, setState] = useState<StreamState>('idle');
  const [messages, setMessages] = useState<TMessage[]>([]);
  const [error, setError] = useState<unknown | null>(null);

  // Hold the current abort controller in a ref so callbacks stay stable.
  const controllerRef = useRef<AbortController | null>(null);

  // Keep the most recent options in a ref so user callbacks can change between renders
  // without forcing the consumer to memoize them.
  const optionsRef = useRef(streamOptions);
  useEffect(() => {
    optionsRef.current = streamOptions;
  });

  const stop = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.abort();
      controllerRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    stop();
    setMessages([]);
    setError(null);
    setState('idle');
  }, [stop]);

  const start = useCallback(
    async (url: string, body?: TBody) => {
      // Cancel any in-flight stream
      if (controllerRef.current) {
        controllerRef.current.abort();
      }
      const controller = new AbortController();
      controllerRef.current = controller;

      setMessages([]);
      setError(null);
      setState('opening');

      try {
        await streamRequest<TBody, TMessage>({
          ...optionsRef.current,
          url,
          body,
          signal: controller.signal,
          onOpen: (response) => {
            setState('streaming');
            optionsRef.current.onOpen?.(response);
          },
          onMessage: (data, event) => {
            if (bufferMessages) {
              setMessages((prev) => accumulate(prev, data));
            }
            // Note: useSSEStream does not expose per-message callback via options;
            // user reads from the `messages` array. Advanced users can pass
            // their own callback inside `streamOptions` if they extend the type.
            void event;
          },
          onDone: () => {
            setState((s) => (s === 'aborted' || s === 'error' ? s : 'done'));
            optionsRef.current.onDone?.();
            controllerRef.current = null;
          },
          onError: (err) => {
            setError(err);
            setState('error');
            optionsRef.current.onError?.(err);
            controllerRef.current = null;
          },
          onAbort: () => {
            setState('aborted');
            optionsRef.current.onAbort?.();
            controllerRef.current = null;
          },
        });
      } catch (err) {
        // streamRequest only rethrows non-abort errors; onError already fired.
        // We rely on state having been set inside the handlers above.
        if (err instanceof Error && err.name !== 'AbortError') {
          setError(err);
          setState('error');
        }
      }
    },
    [accumulate, bufferMessages]
  );

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (controllerRef.current) {
        controllerRef.current.abort();
        controllerRef.current = null;
      }
    };
  }, []);

  const isStreaming = state === 'opening' || state === 'streaming';

  return { state, messages, error, isStreaming, start, stop, reset };
}
