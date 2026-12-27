import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const simulatorArtifact = /^https:\/\/github\.com\/Easonlin1018\/Anime\/actions\/runs\/\d+\/artifacts\/\d+$/i;
const routableStatuses = new Set(['running', 'idle', 'completed', 'interrupted', 'failed']);
const statusValues = new Set([...routableStatuses, 'unlisted', 'unavailable']);
const eventValues = new Set(['inventory', 'dispatch', 'checkpoint']);

function required(value, field, pattern) {
  if (typeof value !== 'string' || !value.trim() || (pattern && !pattern.test(value))) {
    throw new Error(`Invalid ${field}`);
  }
  return value;
}

async function firstSessionRecord(path) {
  const file = await open(path, 'r');
  try {
    const chunks = [];
    const buffer = Buffer.alloc(4096);
    for (;;) {
      const { bytesRead } = await file.read(buffer);
      const chunk = buffer.subarray(0, bytesRead);
      const newline = chunk.indexOf(10);
      chunks.push(Buffer.from(newline < 0 ? chunk : chunk.subarray(0, newline)));
      if (!bytesRead || newline >= 0) break;
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    await file.close();
  }
}

async function record(path, input) {
  const parentId = required(input.parentId, 'parentId', uuid);
  const sessionId = required(input.sessionId, 'sessionId', uuid);
  const agentPath = required(input.agentPath, 'agentPath', /^\/root\/.+/);
  const sessionFile = required(input.sessionFile, 'sessionFile');
  const meta = await firstSessionRecord(sessionFile);
  const spawn = meta.payload?.source?.subagent?.thread_spawn;
  if (meta.type !== 'session_meta' || meta.payload?.id !== sessionId ||
      spawn?.parent_thread_id !== parentId || spawn?.agent_path !== agentPath) {
    throw new Error('Codex session metadata does not match the supplied session, parent and agent path');
  }
  if (!statusValues.has(input.status) || !eventValues.has(input.event)) {
    throw new Error('Invalid status or event');
  }
  const handoff = input.handoff;
  if (!handoff || !Array.isArray(handoff.refs) || handoff.refs.some(ref => typeof ref !== 'string')) {
    throw new Error('handoff must contain a refs array');
  }
  const observedAt = new Date(input.observedAt ?? Date.now()).toISOString();
  let activitySource = input.event;
  let activityTime = observedAt;
  if (input.lastActivityAt) {
    activityTime = input.lastActivityAt;
    activitySource = 'runtime_observation';
  } else if (input.event === 'inventory') {
    activityTime = (await stat(sessionFile)).mtime;
    activitySource = 'rollout_last_write';
  }
  const entry = {
    parentId,
    sessionId,
    agentPath,
    role: required(input.role, 'role', /^[a-z][a-z0-9_]*$/),
    event: input.event,
    status: input.status,
    task: required(input.task, 'task'),
    round: input.round ?? null,
    reason: input.reason ?? null,
    replacesSessionId: input.replacesSessionId ? required(input.replacesSessionId, 'replacesSessionId', uuid) : null,
    observedAt,
    lastActivityAt: new Date(activityTime).toISOString(),
    handoff: {
      summary: required(handoff.summary, 'handoff.summary'),
      next: required(handoff.next, 'handoff.next'),
      refs: handoff.refs,
    },
    evidence: { sessionFile: basename(sessionFile), startedAt: meta.timestamp, activitySource },
  };
  await mkdir(path, { recursive: true });
  const eventPath = join(path, `${Date.now()}-${randomUUID()}.json`);
  const scratch = `${eventPath}.tmp`;
  try {
    await writeFile(scratch, `${JSON.stringify(entry)}\n`, { flag: 'wx', flush: true });
    await rename(scratch, eventPath);
  } finally {
    await unlink(scratch).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  return entry;
}

async function readRegistry(path) {
  let files;
  try {
    files = await readdir(path);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const entries = [];
  for (const file of files.filter(name => name.endsWith('.json')).sort()) {
    entries.push(JSON.parse(await readFile(join(path, file), 'utf8')));
  }
  return entries;
}

function latestBySession(entries) {
  const latest = new Map();
  for (const entry of entries) {
    const previous = latest.get(entry.sessionId);
    if (!previous || previous.observedAt <= entry.observedAt) latest.set(entry.sessionId, entry);
  }
  return [...latest.values()].sort((a, b) => b.observedAt.localeCompare(a.observedAt));
}

function liveStatus(status) {
  return typeof status === 'string' ? status : Object.keys(status ?? {})[0];
}

function taskCheckpoint(entries, sessionId, task) {
  const candidates = entries.filter(entry => entry.sessionId === sessionId && entry.task === task);
  return latestBySession(candidates.filter(entry => entry.event !== 'inventory'))[0] ?? latestBySession(candidates)[0];
}

function route(entries, input) {
  const parentId = required(input.parentId, 'parentId', uuid);
  const role = required(input.role, 'role', /^[a-z][a-z0-9_]*$/);
  const task = required(input.task, 'task');
  if (!Array.isArray(input.live?.agents)) throw new Error('Supply the current list_agents result as live');
  if (input.authorSessionId) required(input.authorSessionId, 'authorSessionId', uuid);
  const prior = latestBySession(entries.filter(entry => entry.role === role));

  if (input.freshReason) {
    if (role !== 'independent_review') throw new Error('A fresh context exception applies to independent review');
    return { action: 'spawn_fresh_review', reason: required(input.freshReason, 'freshReason'), task };
  }

  const current = latestBySession(entries.filter(entry => entry.parentId === parentId));
  const reachable = new Map();
  const unverified = [];
  for (const agent of input.live.agents) {
    if (agent.agent_name === '/root') continue;
    const suppliedId = input.liveSessionIds?.[agent.agent_name];
    const confirmedId = suppliedId ? required(suppliedId, 'live session UUID', uuid) : null;
    const matches = current.filter(entry => entry.agentPath === agent.agent_name && (!confirmedId || entry.sessionId === confirmedId));
    if (matches.length !== 1) {
      unverified.push(agent.agent_name);
      continue;
    }
    const status = liveStatus(agent.agent_status);
    if (routableStatuses.has(status)) reachable.set(matches[0].sessionId, status);
  }
  if (unverified.length) return { action: 'verify_live_agents', paths: unverified, task };

  const available = current.filter(entry => entry.role === role && entry.sessionId !== input.authorSessionId && reachable.has(entry.sessionId))
    .map(entry => ({ entry, checkpoint: taskCheckpoint(entries, entry.sessionId, task) }));
  const existing = available.find(({ checkpoint }) => checkpoint && checkpoint.status !== 'completed') ??
    available.find(({ checkpoint }) => checkpoint) ?? available[0];
  if (existing) {
    return {
      action: reachable.get(existing.entry.sessionId) === 'running' ? 'send_message' : 'followup_task',
      target: existing.entry.sessionId,
      agentPath: existing.entry.agentPath,
      sessionId: existing.entry.sessionId,
      task,
      handoff: existing.checkpoint?.handoff ?? null,
    };
  }

  const previousTask = input.previousTask ? required(input.previousTask, 'previousTask') : task;
  const previousSessionId = input.previousSessionId ? required(input.previousSessionId, 'previousSessionId', uuid) : null;
  const candidates = prior.filter(entry => entry.sessionId !== input.authorSessionId &&
    (previousSessionId ? entry.sessionId === previousSessionId : entry.parentId === parentId));
  const previous = candidates.map(entry => taskCheckpoint(entries, entry.sessionId, previousTask)).find(Boolean);
  const recoverable = previous ?? candidates[0];
  if (!input.unavailableReason && recoverable?.parentId === parentId) {
    return {
      action: 'followup_task',
      target: recoverable.sessionId,
      agentPath: recoverable.agentPath,
      sessionId: recoverable.sessionId,
      task,
      handoff: previous?.handoff ?? null,
      reason: 'Try the verified UUID directly before replacing an agent absent from the live list',
    };
  }
  if (!previous) {
    if (previousSessionId) throw new Error('No verified handoff for the specified previous session and task');
    const earlierSessions = prior.filter(entry => entry.parentId !== parentId && entry.sessionId !== input.authorSessionId &&
      taskCheckpoint(entries, entry.sessionId, task));
    if (earlierSessions.length) {
      return { action: 'select_prior_session', sessionIds: earlierSessions.map(entry => entry.sessionId), role, task };
    }
    if (!candidates.length) return { action: 'spawn_first', role, task };
    return { action: 'select_prior_task', sessions: candidates.map(({ sessionId, task }) => ({ sessionId, task })), role, task };
  }

  const recovery = {
    priorSessionId: previous.sessionId,
    priorParentId: previous.parentId,
    priorTask: previous.task,
    role,
    task,
    handoff: previous.handoff,
  };
  return input.unavailableReason
    ? { action: 'spawn_replacement', reason: required(input.unavailableReason, 'unavailableReason'), ...recovery }
    : { action: 'confirm_recovery_unavailable', ...recovery };
}

async function inputJson() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function hookContext(entries, parentId) {
  const current = latestBySession(entries.filter(entry => entry.parentId === parentId));
  const lines = current.map(entry => `${entry.agentPath} | ${entry.role} | ${entry.sessionId} | ${entry.status} | observed ${entry.observedAt} | activity ${entry.lastActivityAt ?? entry.observedAt}`);
  return {
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: [
        'Anime Tracker. Before assigning work, use the native live agent list and match UUIDs against the project registry. Reuse or resume the existing agent when reachable. Stored states are previous observations.',
        ...lines,
      ].join('\n'),
    },
  };
}

function hasEvidence(refs) {
  return Array.isArray(refs) && refs.some(ref => typeof ref === 'string' && ref.trim());
}

function checkSentinel(handoff, candidateSha) {
  const review = handoff.sentinel?.latestReview;
  if (review?.sha !== candidateSha || review.status !== 'passed' ||
      !Array.isArray(review.blockingFindings) || review.blockingFindings.length || !hasEvidence(review.evidence)) {
    throw new Error(`Sentinel review is incomplete for ${candidateSha}`);
  }
  const reviewerSessionId = required(review.reviewerSessionId, 'reviewer session ID', uuid);
  return { candidateSha, reviewerSessionId, status:review.status, evidence:review.evidence };
}

function checkRelease(handoff, candidateSha, sentinel) {
  const scout = handoff.userExperience;
  if (scout?.checkedSha !== candidateSha || scout.role !== 'user_experience' || scout.status !== 'passed' ||
      !Array.isArray(scout.blockingFindings) || scout.blockingFindings.length || !hasEvidence(scout.evidence)) {
    throw new Error(`Scout usability acceptance is incomplete for ${candidateSha}`);
  }
  const sessionId = required(scout.sessionId, 'Scout session ID', uuid);
  if (sessionId.toLowerCase() === sentinel.reviewerSessionId.toLowerCase()) {
    throw new Error('Sentinel and Scout must use distinct sessions');
  }

  const { iosSafari, iosHomeScreen } = handoff.nextProductCandidate.verification ?? {};
  const acceptedArtifact = check => check?.status === 'passed' && check.previewRevision === candidateSha &&
    check.productSha === candidateSha && typeof check.artifact === 'string' && simulatorArtifact.test(check.artifact);
  if (!acceptedArtifact(iosSafari) || !Number.isInteger(iosSafari.total) ||
      iosSafari.total < 1 || iosSafari.passed !== iosSafari.total) {
    throw new Error(`iPhone Simulator Safari acceptance is incomplete for ${candidateSha}`);
  }
  if (!acceptedArtifact(iosHomeScreen) || iosHomeScreen.installed !== true ||
      iosHomeScreen.standalone !== true || iosHomeScreen.offlineReopen !== true) {
    throw new Error(`iPhone Simulator Home Screen acceptance is incomplete for ${candidateSha}`);
  }
  if (iosSafari.artifact.toLowerCase() === iosHomeScreen.artifact.toLowerCase()) {
    throw new Error('Safari and Home Screen require distinct simulator artifacts');
  }
  return {
    candidateSha, status:'passed', sentinel,
    scout:{ sessionId, evidence:scout.evidence },
    simulator:{ safari:iosSafari.artifact, homeScreen:iosHomeScreen.artifact },
  };
}

function currentReleaseIndex(handoff, repo) {
  const published = handoff.productionRelease;
  const pinned = handoff.nextProductCandidate;
  const saved = Object.entries(handoff).filter(([key]) => /^previous.*Candidate$/u.test(key)).map(([, value]) => value);
  const releaseRecords = [pinned, ...saved];
  const sha = /^[a-f\d]{40}$/u;
  const sameRuntime = (product, checkout, release, extra = []) => {
    if (!sha.test(product ?? '') || !sha.test(checkout ?? '') || !/^series-storage-integration-\d+$/u.test(release)) return null;
    if (product === checkout) return true;
    const shared = ['index.html','sw.js','library','updates','manifest.webmanifest','events.json','manga-next-chapter-schedules.json','search-results','icons','vendor',
      'sync-config.js','spotify-config.js','v11-core.js','v11-ui.js','v11-styles.css','cross-media.js','spotify-themes.js'];
    try {
      execFileSync('git', ['diff','--quiet',product,checkout,'--',...shared,`releases/${release}`, ...extra], { cwd:repo,stdio:'ignore' });
      return true;
    } catch (error) { return error.status === 1 ? false : null; }
  };
  function platforms(record) {
    if (!record?.sha) return null;
    const v = record.verification ?? {};
    const simulator = check => {
      if (!check || check.productSha !== record.sha || check.previewRevision !== record.sha) return { status:'pending' };
      const bytesEqual = sameRuntime(record.sha,check.checkoutSha,record.release);
      return { status:check.status === 'passed' && bytesEqual !== true ? 'unverified-runtime' : check.status,
        productSha:check.productSha, checkoutSha:check.checkoutSha, previewRevision:check.previewRevision,
        productBytesEqual:bytesEqual, verifiedShell:check.productionEntry ?? null, artifact:check.artifact, run:check.url,
        ...(check.total ? { passed:check.passed,total:check.total } : {}),
        ...(check.installed ? { installed:!!check.installed,standalone:!!check.standalone,offlineReopen:!!check.offlineReopen } : {}) };
    };
    let web = {status:"pending"};
    if (v.webCloud?.sha === record.sha) {
      const { checkoutSha = v.webCloud.sha } = v.webCloud;
      const bytesEqual = sameRuntime(record.sha,checkoutSha,record.release,["scripts"]);
      web = { ...v.webCloud,checkoutSha,productBytesEqual:bytesEqual,
        status:v.webCloud.status === "passed" && bytesEqual !== true ? "unverified-runtime" : v.webCloud.status };
    }
    return { node:v.node ?? {status:'pending'}, browser:v.browser ?? {status:'pending'},
      upgrade:v.serviceWorkerUpgrade ?? {status:'pending'}, web,
      safari:simulator(v.iosSafari), homeScreen:simulator(v.iosHomeScreen),
      pendingAcceptance:record.pendingAcceptance ?? [] };
  }
  const deployed = published?.productSha && releaseRecords.find(record =>
    record?.release === published.release && record.sha === published.productSha && record.verification);
  const candidate = pinned?.sha && pinned.sha !== published?.productSha ? pinned : null;
  return { current:{
    production:published?.productSha ? { release:published.release, productSha:published.productSha,
      mergeSha:published.mergeSha,url:published.url,pagesRun:published.pagesRun,
      deployment:published.pagesRun && published.mergeSha ? 'recorded' : 'pending', platforms:platforms(deployed) } : null,
    candidate:candidate ? { release:candidate.release,productSha:candidate.sha,pullRequest:candidate.pullRequest,
      status:candidate.status,platforms:platforms(candidate) } : null,
    tasks:handoff.maintenanceWork ?? [],
  } };
}
async function main() {
  const [command, parentId] = process.argv.slice(2);
  if (command === 'current') {
    const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding:'utf8' }).trim();
    const handoff = JSON.parse(await readFile(join(repo, 'qa', 'handoff-state.json'), 'utf8'));
    return currentReleaseIndex(handoff, repo);
  }
  if (command === 'check-review' || command === 'check-release') {
    const candidateSha = required(parentId, 'full candidate SHA', /^[a-f\d]{40}$/);
    const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    const handoff = JSON.parse(await readFile(join(repo, 'qa', 'handoff-state.json'), 'utf8'));
    if (handoff.nextProductCandidate?.sha !== candidateSha) {
      throw new Error('Requested SHA does not match the current product candidate in qa/handoff-state.json');
    }
    const sentinel = checkSentinel(handoff, candidateSha);
    if (command === 'check-review') return sentinel;
    const type = execFileSync('git', ['cat-file', '-t', candidateSha], { cwd:repo, encoding:'utf8' }).trim();
    if (type !== 'commit') throw new Error('The current product SHA is not a Git commit');
    return checkRelease(handoff, candidateSha, sentinel);
  }
  const commonDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim();
  const path = join(commonDir, 'codex-agent-registry');
  if (command === 'record') return record(path, await inputJson());
  if (command === 'path') return path;

  const entries = await readRegistry(path);
  const parent = parentId ?? process.env.CODEX_THREAD_ID;
  const scope = () => {
    if (parent === '--all') return entries;
    const verifiedParent = required(parent, 'parent UUID or --all', uuid);
    return entries.filter(entry => entry.parentId === verifiedParent);
  };
  switch (command) {
    case 'inspect': return {
      registry: path,
      agents: latestBySession(scope()),
    };
    case 'history': return scope();
    case 'route': return route(entries, await inputJson());
    case 'hook': return hookContext(entries, (await inputJson()).session_id);
    default: throw new Error('Use path, inspect, history, record, route, hook, current, check-review or check-release');
  }
}

try {
  const result = await main();
  process.stdout.write(`${typeof result === 'string' ? result : JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`Agent registry: ${error.message}\n`);
  process.exitCode = 1;
}
