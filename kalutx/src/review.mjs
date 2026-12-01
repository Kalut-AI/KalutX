import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { connect, frozen, receipt, submit } from './mcp.mjs';
import { releasedImage } from './image.mjs';
import { workers } from './docker.mjs';
import { configFor } from './config.mjs';
import { event } from './event.mjs';
import { orchestrate } from './contracts.mjs';
import { publish } from './publish.mjs';
import { ensure, run, release, ReviewError } from './common.mjs';

export const help = 'KalutX ' + release + '\nUsage: kalutx review-mr [--codex-config FILE] [-c key=value] [--image IMAGE] [--prepared FILE] [--no-comments]\nReview the current GitHub pull_request or GitLab merge_request_event using three isolated reviewers and a policy judge.\nExit 0: confirmed review; 1: operational failure; 2: changes requested.';

export async function supervise({ mcp, ev, prepared, review, signal, comments }) {
  await mcp.call('kalut_status');
  const job = prepared || await mcp.call('prepare_merge_request_review', ev.metadata);
  const id = job.review_job_id;
  ensure(Number.isSafeInteger(id) && id > 0 && job.correlation_key, 'Invalid prepared Kalut job.');
  let submitted = false;
  let bound = !prepared;
  const status = () => mcp.call('get_review_status', { review_run_id: id });
  let result;
  try {
    if (job.status === 'completed') {
      const saved = await status();
      ensure(receipt(saved,id) && saved.submitted_result, 'Saved review has no matching completed receipt.');
      result = saved.submitted_result;
    } else {
      ensure(['in_progress','incomplete'].includes(job.status), 'Prepared job already ended.');
      const bundle = frozen(job);
      // Binding is independently checked by Kalut at submission. Check supplied attempts before spending model budget.
      ensure(job.system_prompt.includes('merge_request.commit_sha' + '\x60: \x60' + ev.head + '\x60') &&
        job.system_prompt.includes('merge_request.external_id' + '\x60: \x60' + ev.id + '\x60') &&
        job.system_prompt.includes('merge_request.provider' + '\x60: \x60' + ev.provider + '\x60'),
        'Prepared job belongs to a different revision or request.', 'context_unavailable');
      bound = true;
      result = await review(job, bundle);
      signal.throwIfAborted();
      await submit(mcp, job, result);
    }
    submitted = true;
    ensure(result.merge_request?.commit_sha === ev.head && result.merge_request.external_id === ev.id &&
      result.merge_request.provider === ev.provider, 'Saved review belongs to a different request.');
    console.log('Confirmed completed Kalut job ' + id + ' for ' + ev.head + ' (' + result.findings.length + ' findings).');
    if (comments) await comments(ev, result);
    return result.summary.status === 'changes_requested' ? 2 : 0;
  } catch (error) {
    if (!submitted && bound && ['in_progress','incomplete'].includes(job.status)) {
      const saved = await status();
      if (saved.review_job_id === id && saved.status === 'in_progress') {
        const cancel = signal.aborted && signal.reason !== 'timeout';
        const args = { review_run_id: id, correlation_key: job.correlation_key };
        if (!cancel) args.reason = signal.reason === 'timeout' ? 'timed_out' : (error.reason || 'agent_error');
        await mcp.call(cancel ? 'cancel_review' : 'report_review_failure', args);
      }
    }
    throw error;
  }
}

export async function main(argv) {
  const {values} = parseArgs({ args:argv, options: {
    help:{type:'boolean',short:'h'}, 'no-comments':{type:'boolean'}, config:{type:'string',multiple:true,short:'c'},
    'codex-config':{type:'string'}, image:{type:'string'}, prepared:{type:'string'},
  }});
  if (values.help) { console.log(help); return 0; }
  const ev = event();
  const settings = await configFor(ev.base,values);
  const mcp = await connect(settings.endpoint,settings.token);
  const controller = new AbortController();
  const cancel = () => controller.abort('cancelled');
  process.once('SIGTERM',cancel); process.once('SIGINT',cancel);
  const timer = setTimeout(() => controller.abort('timeout'), 24 * 60000);
  try {
    const prepared = values.prepared && JSON.parse(await readFile(values.prepared,'utf8'));
    return await supervise({
      mcp, ev, prepared, signal:controller.signal, comments:values['no-comments'] ? null : publish,
      async review(job, bundle) {
        const diff = (await run('git',['diff','--no-ext-diff','--no-textconv','--no-color',ev.base + '...' + ev.head,'--'],
          { signal:controller.signal,limit:4 * 1024 * 1024 })).text;
        const image = values.image || process.env.KALUTX_IMAGE || await releasedImage(controller.signal);
        const workersApi = await workers(image,ev.head,settings.agents,controller.signal);
        try {
          const agent = async (...args) => {
            for (let attempt = 0;;attempt++) {
              try { return await workersApi.agent(...args); }
              catch (error) { if (attempt || controller.signal.aborted) throw error; }
            }
          };
          return await orchestrate({ agent, ...bundle, diff, reference:ev.reference, job });
        } finally { await workersApi.clean(); }
      },
    });
  } finally {
    clearTimeout(timer); process.off('SIGTERM',cancel); process.off('SIGINT',cancel); await mcp.close();
  }
}
