import { AsyncLocalStorage } from 'node:async_hooks';
/** Counts the tokens of all model calls that belong to one agent run. */
export const usage = new AsyncLocalStorage<{ in: number; out: number }>();
