import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { ensure, roles } from './common.mjs';
import { gitText } from './event.mjs';

function table(value) { return value && typeof value === 'object' && !Array.isArray(value); }
export function overlay(...layers) {
  const result = Object.create(null);
  for (const layer of layers) for (const [key, value] of Object.entries(layer || {})) {
    ensure(!['__proto__','constructor','prototype'].includes(key), 'Invalid configuration key.');
    result[key] = table(value) ? overlay(table(result[key]) ? result[key] : {}, value) : value;
  }
  return result;
}
export function cliSettings(values) {
  return overlay(...values.map(value => parse(value)));
}
export async function configFor(base, options) {
  const review = parse(await gitText(base, '.kalutx/review.toml', true));
  const projectConfig = parse(await gitText(base, '.codex/config.toml', true));
  const homeFile = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml');
  const home = await readFile(homeFile, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  const native = overlay(parse(home), projectConfig,
    options['codex-config'] && parse(await readFile(options['codex-config'], 'utf8')));
  const settings = cliSettings(options.config || []);
  const agents = {};
  for (const name of roles) {
    const role = review.agents?.[name] || {};
    const instructions = role.instructions_file ? await gitText(base, role.instructions_file)
      : await readFile(new URL('../agents/' + name + '.md', import.meta.url), 'utf8');
    const codex = overlay({ model: name === 'judge' ? 'gpt-5.4' : 'gpt-5.4-mini',
      model_reasoning_effort: name === 'judge' ? 'high' : 'medium' }, native, review.codex, role.codex, settings);
    // Worker homes are private. Lifecycle tools and shared remote tools belong to the supervisor.
    delete codex.mcp_servers;
    agents[name] = { instructions, codex };
  }
  const mcp = overlay(native, review.codex, settings).mcp_servers?.kalut || {};
  const endpoint = process.env.KALUT_MCP_URL || mcp.url || 'https://api.kalut.tech/mcp';
  const token = process.env[mcp.bearer_token_env_var || 'KALUT_PROJECT_SECRET'];
  return { agents, endpoint, token };
}
