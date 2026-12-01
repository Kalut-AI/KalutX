import { createHash } from 'node:crypto';
import { ensure, validate } from './common.mjs';

const str = { type: 'string' };
const strings = { type: 'array', items: str };
const integer = { type: 'integer' };
const nullable = (type) => ({ type: [type, 'null'] });
const list = items => ({ type: 'array', items });
const object = properties => ({ type: 'object', properties, additionalProperties: false, required: Object.keys(properties) });
const finding = object({
  title: str, description: str, recommendation: str, evidence: strings,
  category: str, severity: { type: 'string', enum: ['low','medium','high','critical'] },
  confidence: { type: 'number' }, policy_id: nullable('integer'), rule_id: nullable('string'),
  location: object({ file: str, start_line: integer, end_line: integer }),
  identity: str,
});
export const candidatesSchema = object({ findings: list(finding) });
export const groupsSchema = object({ groups: list(object({ members: strings, reason: str })) });
export const verdictSchema = object({
  accepted: list(object({ members: strings, finding })),
  rejected: list(object({ members: strings, reason: str })),
});
export const editSchema = object({
  text: str, comments: list(object({ id: str, title: str, description: str, recommendation: str })),
});
function partition(groups, ids) {
  const members = groups.flatMap(group => group.members);
  ensure(groups.every(group => group.members.length) && members.length === ids.length &&
    new Set(members).size === ids.length && ids.every(id => members.includes(id)),
    'Agent decisions did not account for every candidate exactly once.', 'output_validation_failed');
}
export async function orchestrate({ agent, policy, diff, reference, job, schema }) {
  const context = { policy, diff };
  const attempts = await Promise.allSettled([1,2,3].map(async number => {
    const res = await agent('reviewer' + number, context, candidatesSchema);
    return validate(candidatesSchema, res, 'Reviewer').findings.map((item, i) =>
      ({ id: number + '-' + (i + 1), finding: item }));
  }));
  const failed = attempts.find(attempt => attempt.status === 'rejected');
  if (failed) throw failed.reason;
  const candidates = attempts.flatMap(attempt => attempt.value);
  const ids = candidates.map(x => x.id);
  const grouped = await agent('orchestrator', { ...context, task: 'Group all candidates', candidates }, groupsSchema);
  validate(groupsSchema, grouped, 'Orchestrator');
  partition(grouped.groups, ids);
  const verdict = await agent('judge', { ...context, candidates, groups: grouped.groups }, verdictSchema);
  validate(verdictSchema, verdict, 'Judge');
  partition([...verdict.accepted, ...verdict.rejected], ids);
  const findings = verdict.accepted.map(({ finding }) => {
    const { identity, ...result } = finding;
    ensure(identity.trim() && result.location.start_line > 0 && result.location.end_line >= result.location.start_line &&
      result.evidence.some(value => value.trim()), 'Judge supplied an unsupported finding.', 'output_validation_failed');
    if (result.policy_id == null) delete result.policy_id;
    if (result.rule_id == null) delete result.rule_id;
    const key = [result.location.file, result.rule_id || '', identity.trim().toLowerCase()];
    result.fingerprint = createHash('sha256').update(JSON.stringify(key)).digest('hex');
    result.id = 'KX-' + result.fingerprint.slice(0, 20);
    return result;
  });
  ensure(new Set(findings.map(x => x.id)).size === findings.length, 'Duplicate accepted finding identity.');
  const edits = await agent('orchestrator', { task: 'Edit accepted comments and summarize the verdict', findings, policy }, editSchema);
  validate(editSchema, edits, 'Final comments');
  partition(edits.comments.map(comment => ({ members: [comment.id] })), findings.map(x => x.id));
  const comments = new Map(edits.comments.map(comment => [comment.id, comment]));
  const severities = ['critical', 'high', 'medium', 'low'];
  const risk = severities.find(level => findings.some(f => f.severity === level)) || 'low';
  const status = ['critical','high'].includes(risk) ? 'changes_requested' : findings.length ? 'commented' : 'approved';
  return validate(schema, {
    schema_version: job.output_schema_version, review_run_id: job.review_job_id, merge_request: reference,
    summary: { status, risk_level: risk, text: edits.text },
    findings: findings.map(f => ({ ...f, ...comments.get(f.id) })),
  }, 'Kalut result');
}
