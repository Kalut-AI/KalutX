import { setTimeout as delay } from 'node:timers/promises';
import { ReviewError, validate } from './common.mjs';

// Keep model output, provider errors and the reviewed source inside the worker.
export const failure = { execution: 31, missing: 32, json: 33, schema: 34 };
const labels = new Map([
  [failure.execution, 'model execution failed'],
  [failure.missing, 'missing model output'],
  [failure.json, 'invalid JSON'],
  [failure.schema, 'output failed schema validation'],
]);

export function decodeRole(raw, schema) {
  // Some gateways wrap the entire JSON document despite structured output.
  const text = raw.trim();
  const fenced = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i);
  return validate(schema, JSON.parse(fenced ? fenced[1] : text), 'Role output');
}

export class RoleFailure extends ReviewError {
  constructor(role, code) {
    const invalid = code === failure.json || code === failure.schema;
    super(role + ': ' + (labels.get(code) || 'worker execution failed'),
      invalid ? 'output_validation_failed' : 'agent_error');
  }
}

export async function runRole(agent, signal, args, wait = delay, warn = console.warn) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await agent(...args);
    } catch (error) {
      if (!(error instanceof RoleFailure) || signal.aborted || attempt >= 2) throw error;
      warn('KalutX: ' + error.publicMessage + '. Retrying this role only.');
      await wait(attempt === 0 ? 5000 : 15000, undefined, { signal });
    }
  }
}
