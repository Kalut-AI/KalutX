import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ensure, ReviewError, release } from './common.mjs';

// Only these machine codes may enter CI logs. Server messages can contain customer data.
const reviewErrorCodes = new Set([
  'review_policy_not_assigned', 'review_rule_not_in_bundle', 'review_coverage_not_in_bundle',
  'review_attempt_mismatch', 'review_already_failed', 'review_already_cancelled', 'review_result_conflict',
  'review_run_mismatch', 'merge_request_mismatch', 'commit_sha_mismatch', 'schema_invalid', 'validation_error',
]);
function rejection(name, data) {
  const code = data?.error?.code ?? data?.code;
  const detail = reviewErrorCodes.has(code) ? ' (' + code + ')' : '';
  return new ReviewError('Kalut rejected ' + name + detail + '.', 'output_validation_failed');
}
export async function connect(url, token) {
  ensure(token, 'Set KALUT_PROJECT_SECRET.');
  const client = new Client({ name: 'kalutx', version: release });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: 'Bearer ' + token }, redirect: 'error' },
  });
  await client.connect(transport);
  return {
    async call(name, args = {}) {
      const response = await client.callTool({ name, arguments: args }, undefined, { timeout: 30000 });
      let data = response.structuredContent;
      if (data == null) {
        const text = response.content.find(item => item.type === 'text')?.text;
        try { data = JSON.parse(text); }
        catch { throw rejection(name); }
      }
      if (response.isError || data?.error || data == null) throw rejection(name, data);
      return data;
    },
    close: () => client.close(),
  };
}

// The current MCP prepare response embeds the frozen schema and policy in the rendered prompt.
// Project only the policy section into worker inputs. The preceding lifecycle section contains a secret.
export function frozen(job) {
  const prompt = job.system_prompt || '';
  const schema = prompt.match(/Required JSON Schema:\s*[\x60]{3}json\s*([\s\S]*?)\n[\x60]{3}/);
  const start = prompt.indexOf('## Part 2 — Review policies and trusted project context');
  ensure(schema && start >= 0 && job.correlation_key, 'Unrecognized prepared review context.', 'context_unavailable');
  const policy = prompt.slice(start).replaceAll(job.correlation_key, '[redacted]');
  return { policy, schema: JSON.parse(schema[1]) };
}
export function receipt(response, jobID) {
  return response?.review_job_id === jobID && response.status === 'completed' &&
    [...(response.receipts || []), response.receipt].some(item => item?.kind === 'completed' &&
      item.review_job_id === jobID && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(item.receipt_id));
}
export async function submit(mcp, job, result) {
  const id = job.review_job_id;
  const data = { review_result: result, correlation_key: job.correlation_key };
  for (let i = 0; i < 3; i++) {
    try {
      const response = await mcp.call('submit_merge_request_review', data);
      if (receipt(response, id)) return;
    } catch (error) {
      if (error instanceof ReviewError) throw error;
    }
    const saved = await mcp.call('get_review_status', { review_run_id: id });
    if (receipt(saved, id)) return;
    ensure(['in_progress','incomplete'].includes(saved.status), 'Kalut job ended before submission.');
  }
  throw new ReviewError('Could not confirm a completed Kalut receipt.');
}
