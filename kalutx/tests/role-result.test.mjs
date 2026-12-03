import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeRole, failure, RoleFailure, runRole } from '../src/role-result.mjs';
import { ReviewError } from '../src/common.mjs';

const schema = { type:'object', properties:{ findings:{type:'array'} }, required:['findings'], additionalProperties:false };
const json = '{"findings":[]}';
const fenced = '\x60\x60\x60json\n' + json + '\n\x60\x60\x60';

test('a single JSON document must still satisfy the role schema', () => {
  for (const raw of [json, fenced, fenced.replaceAll('\n', '\r\n')]) {
    assert.deepEqual(decodeRole(raw, schema), {findings:[]});
  }
  for (const raw of ['{}', json + json, 'comment\n' + fenced, fenced + '\ncomment', fenced.replace(json, '{}')]) {
    assert.throws(() => decodeRole(raw, schema));
  }
});

test('a transient failure retries only its role with the same inputs and bounded delays', async () => {
  const waits = [], messages = [], args = ['judge', { private:'private prompt' }, schema];
  let calls = 0;
  const agent = async (...received) => {
    assert.deepEqual(received, args);
    if (++calls < 3) throw new RoleFailure('judge', failure.schema);
    return 'complete';
  };
  const result = await runRole(agent, new AbortController().signal, args,
    async ms => waits.push(ms), message => messages.push(message));
  assert.equal(result, 'complete');
  assert.deepEqual(waits, [5000, 15000]);
  assert.equal(messages.length, 2);
  assert.ok(messages.every(m => m.includes('schema') && !m.includes('private')));
});

test('role failures stop on exhaustion, non-retryable errors and cancellation', async () => {
  for (const [error, calls] of [[new RoleFailure('reviewer1', failure.json), 3], [new ReviewError('timeout'), 1]]) {
    let count = 0;
    await assert.rejects(runRole(async () => { count++; throw error; },
      new AbortController().signal, [], async () => {}, () => {}), error);
    assert.equal(count, calls);
  }
  const controller = new AbortController();
  let count = 0;
  await assert.rejects(runRole(async () => {
    count++;
    throw new RoleFailure('reviewer2', failure.execution);
  }, controller.signal, [], async () => controller.abort(), () => {}), { name:'AbortError' });
  assert.equal(count, 1);
});
