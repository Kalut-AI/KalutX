#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (args[0] === 'review-mr') {
  try {
    const { main } = await import('../src/review.mjs');
    process.exitCode = await main(args.slice(1));
  } catch (error) {
    console.error('KalutX:', error.publicMessage || 'Review could not complete. Check the CI inputs, credentials and job status.');
    process.exitCode = 1;
  }
} else {
  const require = createRequire(import.meta.url);
  const manifest = require.resolve('@openai/codex/package.json');
  const entry = join(dirname(manifest), JSON.parse(readFileSync(manifest)).bin.codex);
  if (process.execve && process.platform !== 'win32') {
    process.execve(process.execPath, [process.execPath, entry, ...args], process.env);
  } else {
    const child = spawn(process.execPath, [entry, ...args], { stdio: 'inherit' });
    child.once('error', () => { process.exitCode = 1; });
    child.once('exit', (code, signal) => {
      if (signal) process.kill(process.pid, signal);
      else process.exitCode = code;
    });
  }
}
