import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { archiveSnapshot } from '../src/docker.mjs';
import { event } from '../src/event.mjs';

test('snapshot includes export-ignored directories and preserves unsubstituted source',async () => {
  const cwd=process.cwd(), dir=await mkdtemp(join(tmpdir(),'kalutx-snapshot-'));
  try {
    process.chdir(dir); execFileSync('git',['init','-q']); await mkdir('internal');
    await writeFile('internal/source.txt','$Format:%H$\n');
    await writeFile('.gitattributes','internal export-ignore\n*.txt export-subst\n');
    execFileSync('git',['add','.']);execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-qm','base']);
    const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
    await archiveSnapshot(head,createWriteStream(join(dir,'snapshot.tar')),new AbortController().signal);
    await mkdir('extracted'); execFileSync('tar',['-xf','snapshot.tar','-C','extracted']);
    assert.equal(await readFile('extracted/internal/source.txt','utf8'),'$Format:%H$\n');
  } finally {process.chdir(cwd);await rm(dir,{recursive:true,force:true});}
});
test('GitLab merged results use the MR head and base, independent of synthetic pipeline commit',()=>{
  const base='1'.repeat(40),head='2'.repeat(40);
  const gitlab=event({CI_PIPELINE_SOURCE:'merge_request_event',CI_MERGE_REQUEST_IID:'88',CI_MERGE_REQUEST_TITLE:'Change',
    CI_MERGE_REQUEST_DIFF_BASE_SHA:base,CI_MERGE_REQUEST_SOURCE_BRANCH_SHA:head,CI_COMMIT_SHA:'3'.repeat(40),
    CI_MERGE_REQUEST_PROJECT_URL:'https://gitlab.example/org/repo',CI_PROJECT_ID:'4',CI_PIPELINE_ID:'5',CI_JOB_ID:'6'});
  assert.equal(gitlab.base,base);assert.equal(gitlab.head,head);assert.equal(gitlab.reference.provider,'gitlab');
  assert.equal(gitlab.metadata.merge_request_url,'https://gitlab.example/org/repo/-/merge_requests/88');
});
