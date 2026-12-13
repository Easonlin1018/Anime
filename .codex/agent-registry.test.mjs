import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./agent-registry.mjs', import.meta.url));
const parent = 'aaaaaaaa-0000-0000-0000-000000000001';
const otherParent = 'aaaaaaaa-0000-0000-0000-000000000002';
const first = 'bbbbbbbb-0000-0000-0000-000000000001';
const second = 'bbbbbbbb-0000-0000-0000-000000000002';
const agentPath = '/root/qa';
const role = 'native_ios_qa';

test('Sentinel gate requires an evidenced passing review of the exact current product SHA', async t => {
  const tempRoot = await realpath(tmpdir());
  const cwd = await realpath(await mkdtemp(join(tempRoot, 'anime-sentinel-test-')));
  assert.equal(dirname(cwd), tempRoot);
  t.after(() => rm(cwd, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd });
  await mkdir(join(cwd, 'qa'));
  const candidate = 'a'.repeat(40);
  const other = 'b'.repeat(40);
  const review = { sha:candidate, status:'passed', reviewerSessionId:first, blockingFindings:[], evidence:['test: review evidence'] };
  const saveReview = latestReview => writeFile(join(cwd, 'qa', 'handoff-state.json'), JSON.stringify({
    nextProductCandidate:{ sha:candidate }, sentinel:{ latestReview },
  }));
  const check = sha => spawnSync(process.execPath, [script, 'check-review', sha], { cwd, encoding:'utf8' });
  await saveReview(review);
  assert.equal(JSON.parse(check(candidate).stdout).reviewerSessionId, first);
  assert.notEqual(check(other).status, 0);
  assert.notEqual(check(candidate.slice(0, 7)).status, 0);
  for (const incomplete of [
    { sha:other }, { status:'pending' }, { blockingFindings:['wrong group'] }, { evidence:[] },
    { reviewerSessionId:'Sentinel' },
  ]) {
    await saveReview({ ...review, ...incomplete });
    assert.notEqual(check(candidate).status, 0);
  }
});

test('Release gate requires Scout and both iPhone simulator reports for the same product', async t => {
  const tempRoot = await realpath(tmpdir());
  const cwd = await realpath(await mkdtemp(join(tempRoot, 'anime-release-gate-test-')));
  assert.equal(dirname(cwd), tempRoot);
  t.after(() => rm(cwd, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd });
  await mkdir(join(cwd, 'qa'));
  execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'Candidate'], { cwd });
  const candidate = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding:'utf8' }).trim();
  const older = 'b'.repeat(40);
  const artifact = { status:'passed', productSha:candidate, previewRevision:candidate };
  const safariUrl = 'https://github.com/Easonlin1018/Anime/actions/runs/1/artifacts/11';
  const homeUrl = 'https://github.com/Easonlin1018/Anime/actions/runs/2/artifacts/22';
  const handoff = {
    nextProductCandidate:{ sha:candidate, verification:{
      iosSafari:{ ...artifact, artifact:safariUrl, checkoutSha:'c'.repeat(40), passed:9, total:9 },
      iosHomeScreen:{ ...artifact, artifact:homeUrl, installed:true, standalone:true, offlineReopen:true },
    } },
    sentinel:{ latestReview:{ sha:candidate, status:'passed', reviewerSessionId:first, blockingFindings:[], evidence:['review'] } },
    userExperience:{ role:'user_experience', checkedSha:candidate, status:'passed', sessionId:second, blockingFindings:[], evidence:['user tasks'] },
  };
  const check = async state => {
    await writeFile(join(cwd, 'qa', 'handoff-state.json'), JSON.stringify(state));
    return spawnSync(process.execPath, [script, 'check-release', candidate], { cwd, encoding:'utf8' });
  };
  const accepted = await check(handoff);
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(JSON.parse(accepted.stdout).scout.sessionId, second);

  for (const [path, patch, message] of [
    [['sentinel', 'latestReview'], { status:'pending' }, /Sentinel review/],
    [['userExperience'], { status:'baseline-reviewed', checkedSha:older, applicableCandidateSha:candidate }, /Scout usability/],
    [['userExperience'], { checkedSha:older }, /Scout usability/],
    [['userExperience'], { role:'developer' }, /Scout usability/],
    [['userExperience'], { blockingFindings:['Cannot add'] }, /Scout usability/],
    [['userExperience'], { sessionId:first }, /distinct sessions/],
    [['nextProductCandidate', 'verification', 'iosSafari'], { previewRevision:older, checkoutSha:candidate }, /Safari acceptance/],
    [['nextProductCandidate', 'verification', 'iosSafari'], { passed:8 }, /Safari acceptance/],
    [['nextProductCandidate', 'verification', 'iosSafari'], { artifact:'placeholder' }, /Safari acceptance/],
    [['nextProductCandidate', 'verification', 'iosSafari'], { artifact:homeUrl }, /distinct simulator artifacts/],
    [['nextProductCandidate', 'verification', 'iosHomeScreen'], { offlineReopen:false }, /Home Screen acceptance/],
  ]) {
    const state = structuredClone(handoff);
    Object.assign(path.reduce((parent, key) => parent[key], state), patch);
    const rejected = await check(state);
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, message);
  }
});

test('preserves task checkpoints and only resumes verified, reachable sessions', async t => {
  // All IDs and metadata below are synthetic and kept in their own temporary repository.
  const tempRoot = await realpath(tmpdir());
  const cwd = await realpath(await mkdtemp(join(tempRoot, 'anime-agent-registry-test-')));
  assert.equal(dirname(cwd), tempRoot);
  t.after(() => rm(cwd, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd });

  function run(command, input, ...args) {
    return spawnSync(process.execPath, [script, command, ...args], {
      cwd, input: JSON.stringify(input ?? null), encoding: 'utf8', env: { ...process.env, CODEX_THREAD_ID: parent },
    });
  }
  function json(command, input, ...args) {
    const result = run(command, input, ...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  async function fixture(id) {
    const path = join(cwd, `${id}.jsonl`);
    const source = { subagent: { thread_spawn: { parent_thread_id: parent, agent_path: agentPath } } };
    const meta = { type: 'session_meta', payload: { id, source }, timestamp: '2000-01-01T00:00:00Z' };
    await writeFile(path, `${JSON.stringify(meta)}\nPRIVATE TEST TRANSCRIPT`);
    return path;
  }

  const checkpoint = {
    parentId: parent, sessionId: first, agentPath, role, task: 'Files', status: 'running', event: 'checkpoint',
    sessionFile: await fixture(first), observedAt: '2000-01-01T00:01:00Z',
    handoff: { summary: 'Confirmed product SHA', next: 'Check native picker', refs: ['candidate build'] },
  };
  assert.equal(run('record', { ...checkpoint, sessionId: second }).status, 1);
  const saved = json('record', checkpoint);
  assert.equal(saved.lastActivityAt, saved.observedAt);
  const inventory = json('record', { ...checkpoint, event: 'inventory', task: 'Role review', observedAt: '2000-01-01T00:02:00Z' });
  assert.equal(inventory.evidence.activitySource, 'rollout_last_write');

  const live = { agents: [{ agent_name: agentPath, agent_status: { completed: 'finished' } }] };
  const request = { parentId: parent, role, task: 'Files', live };
  const resumed = json('route', request);
  assert.equal(resumed.action, 'followup_task');
  assert.equal(resumed.sessionId, first);
  assert.equal(resumed.target, first);
  assert.deepEqual(resumed.handoff, checkpoint.handoff);
  assert.equal(json('route', { ...request, live: { agents: [{ agent_name: agentPath, agent_status: 'running' }] } }).action, 'send_message');
  assert.equal(json('route', { ...request, task: 'Unrelated' }).handoff, null);
  const absent = { ...request, live: { agents: [] } };
  assert.equal(json('route', absent).target, first);
  assert.equal(json('route', absent).action, 'followup_task');
  assert.equal(json('route', { ...absent, unavailableReason: 'Native follow-up by UUID failed' }).action, 'spawn_replacement');

  json('record', { ...checkpoint, sessionId: second, sessionFile: await fixture(second), task: 'Build', observedAt: '2000-01-01T00:03:00Z' });
  assert.equal(json('route', request).action, 'verify_live_agents');
  assert.equal(json('route', { ...request, liveSessionIds: { [agentPath]: second } }).sessionId, second);
  assert.equal(json('route', { ...request, liveSessionIds: { [agentPath]: second } }).handoff, null);

  const moved = { ...request, parentId: otherParent, live: { agents: [] } };
  assert.equal(json('route', { ...moved, task: 'Unrelated', unavailableReason: 'Different chat' }).action, 'spawn_first');
  assert.equal(json('route', moved).action, 'select_prior_session');
  const recovery = { ...moved, previousSessionId: first };
  assert.equal(json('route', recovery).action, 'confirm_recovery_unavailable');
  const replacement = json('route', { ...recovery, unavailableReason: 'Different chat, native follow-up unavailable' });
  assert.equal(replacement.action, 'spawn_replacement');
  assert.deepEqual(replacement.handoff, checkpoint.handoff);

  assert.equal(json('inspect').agents.length, 2);
  assert.equal(json('history', null, otherParent).length, 0);
  const context = json('hook', { session_id: parent, prompt: 'PRIVATE TEST PROMPT' }).hookSpecificOutput.additionalContext;
  assert.match(context, new RegExp(first));
  assert.doesNotMatch(context, /PRIVATE TEST|Confirmed product SHA/);
});

test("current index verifies differing Web checkout resources and keeps release history separate",async t => {
  const root = await realpath(tmpdir());
  const cwd = await realpath(await mkdtemp(join(root,"anime-release-index-test-")));
  assert.equal(dirname(cwd),root);
  t.after(() => rm(cwd,{recursive:true,force:true}));
  const git = (...args) => execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
  git("init","--quiet");
  const commit = message => {
    git("add",".");
    git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm",message);
    return git("rev-parse","HEAD");
  };
  await mkdir(join(cwd,"qa"));
  await writeFile(join(cwd,"index.html"),"released version");
  const deployed = commit("published");
  await writeFile(join(cwd,"index.html"),"different candidate");
  await writeFile(join(cwd,"events.json"),'{"events":[]}');
  const candidate = commit("candidate");
  await writeFile(join(cwd,"acceptance.txt"),"fixture evidence only");
  const testCheckout = commit("evidence");
  await writeFile(join(cwd,"events.json"),'{"events":[],"changed":true}');
  const alteredData = commit("changed activity payload");
  await writeFile(join(cwd,"events.json"),'{"events":[]}');
  await writeFile(join(cwd,"sync-config.js"),"a different sync configuration");
  const alteredSettings = commit("changed shared application config");
  const lookup = async checkoutSha => {
    await writeFile(join(cwd,"qa","handoff-state.json"), JSON.stringify({
      productionRelease:{release:"series-storage-integration-28",productSha:deployed,mergeSha:deployed,pagesRun:"recorded"},
      previousV28Candidate:{release:"series-storage-integration-28",sha:deployed,verification:{
        iosSafari:{status:"passed",checkoutSha:deployed,previewRevision:deployed,productSha:deployed}
      }},
      nextProductCandidate:{release:"series-storage-integration-29",sha:candidate,verification:{
        webCloud:{status:"passed",sha:candidate,checkoutSha},
        iosSafari:{status:"passed",checkoutSha,previewRevision:candidate,productSha:candidate}
      }}
    }));
    const result = spawnSync(process.execPath,[script,"current"],{cwd,encoding:"utf8"});
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout).current;
  };
  const current = await lookup(testCheckout);
  assert.equal(current.production.productSha,deployed);
  assert.equal(current.production.platforms.safari.status,"passed");
  assert.equal(current.candidate.productSha,candidate);
  assert.equal(current.candidate.platforms.safari.status,"passed");
  assert.equal(current.candidate.platforms.safari.productBytesEqual,true);
  assert.equal(current.candidate.platforms.web.productBytesEqual,true);
  assert.equal(current.candidate.platforms.web.status,"passed");
  const wrong = await lookup(alteredData);
  assert.equal(wrong.candidate.platforms.web.productBytesEqual,false);
  assert.equal(wrong.candidate.platforms.web.status,"unverified-runtime");
  const wrongConfig = await lookup(alteredSettings);
  assert.equal(wrongConfig.candidate.platforms.web.status,"unverified-runtime");
  assert.equal(wrongConfig.candidate.platforms.safari.status,"unverified-runtime");
});
