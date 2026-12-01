import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { ensure, release, run } from './common.mjs';

export async function releasedImage(signal) {
  const base = 'https://github.com/Kalut-AI/KalutX/releases/download/v' + release + '/';
  const res = await fetch(base + 'image.json', { signal });
  ensure(res.ok, 'Could not load the worker image manifest.');
  const { id, reference, sha256 } = await res.json();
  ensure(/^sha256:[a-f0-9]{64}$/.test(id) && /^[a-f0-9]{64}$/.test(sha256) &&
    /^ghcr\.io\/kalut-ai\/kalutx@sha256:[a-f0-9]{64}$/.test(reference), 'Invalid release image manifest.');
  const present = async () => (await run('docker',['image','inspect',id],{allowFailure:true})).code === 0;
  if (await present()) return id;
  if ((await run('docker',['pull','--platform','linux/amd64',reference],{signal,allowFailure:true})).code === 0 && await present()) return id;
  const temp = await mkdtemp(join(tmpdir(),'kalutx-image-'));
  try {
    const archive = await fetch(base + 'worker-amd64.tar.gz',{signal});
    ensure(archive.ok, 'Could not download the worker image.');
    const path = join(temp,'image.tar.gz');
    const hash = createHash('sha256');
    const meter = new Transform({ transform(chunk,_,next) { hash.update(chunk); next(null,chunk); } });
    await pipeline(Readable.fromWeb(archive.body),meter,createWriteStream(path),{signal});
    ensure(hash.digest('hex') === sha256, 'Worker archive checksum mismatch.');
    await run('docker',['load','-i',path],{signal});
    ensure(await present(), 'Loaded worker image ID differs from release manifest.');
    return id;
  } finally { await rm(temp,{force:true,recursive:true}); }
}
