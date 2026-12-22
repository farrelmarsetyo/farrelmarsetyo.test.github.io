/**
 * The Web Worker itself: a thin shell that connects SimHost to the worker's
 * message port, clock and timers. All behaviour lives in SimHost.ts.
 * Farrel: you do not need to open this folder.
 */
import { loadBundledModel } from '../data';
import type { SimCommand, SimEvent } from './protocol';
import { SimHost } from './SimHost';

interface WorkerScope {
  postMessage(message: SimEvent, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<SimCommand>) => void) | null;
}

const scope = self as unknown as WorkerScope;

const host = new SimHost({
  post: (event, transfer) => scope.postMessage(event, transfer ?? []),
  now: () => performance.now(),
  setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  resolveModel: loadBundledModel,
});

scope.onmessage = (event) => host.handle(event.data);
