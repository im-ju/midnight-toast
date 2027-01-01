/**
 * 소리가 실제로 재생되는지 보는 검사.
 *   BASE_URL=http://localhost:4317 node scripts/sound.mjs
 * 서버는 띄우지 않는다. 설치된 Chrome을 쓴다. 자동재생 제한은 브라우저의 기본값 그대로 둔다.
 * Web Audio의 출력에 측정기를 붙여 파형의 크기를 잰다. 듣기 좋은지는 알 수 없다.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4317';
const root = resolve(import.meta.dirname, '..');
const caseIndex = join(root, 'src/case/index.ts');
const jsonPath = /from\s+['"]([^'"]+\.json)['"]/.exec(readFileSync(caseIndex, 'utf8'))?.[1];
if (!jsonPath) throw new Error('src/case/index.ts에서 사건 JSON 경로를 찾지 못했다');
const game = JSON.parse(readFileSync(resolve(dirname(caseIndex), jsonPath), 'utf8'));
const files = readdirSync(join(root, 'assets/audio')).filter((f) => !f.startsWith('.'));

let failed = false;
const report = (ok, what, detail = '') => {
  if (!ok) failed = true;
  console.log(`${ok ? '통과' : '실패'}  ${what}${detail && ` (${detail})`}`);
};

/** 페이지의 코드보다 먼저 돈다. 어느 파일이 언제 시작했는지 적고, 출력에 측정기를 붙인다. */
function instrument() {
  const probe = { contexts: [], started: [], live: new Set(), loops: [] };
  window.__sound = probe;
  const fileOf = new WeakMap();
  const readBody = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function () {
    const data = await readBody.call(this);
    fileOf.set(data, this.url.split('/').pop());
    return data;
  };
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = async function (data, ...rest) {
    const file = fileOf.get(data);
    const buffer = await decode.call(this, data, ...rest);
    fileOf.set(buffer, file);
    return buffer;
  };
  const Original = window.AudioContext;
  window.AudioContext = class extends Original {
    constructor(...args) {
      super(...args);
      const meter = this.createAnalyser();
      meter.fftSize = 32768;
      probe.contexts.push({ context: this, meter });
    }
  };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (target, ...rest) {
    const own = probe.contexts.find((c) => c.context.destination === target);
    if (own) connect.call(this, own.meter);
    return connect.call(this, target, ...rest);
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    const file = fileOf.get(this.buffer) ?? '?';
    probe.started.push(file);
    probe.live.add(this);
    this.addEventListener('ended', () => probe.live.delete(this));
    if (this.loop) probe.loops.push(this);
    return start.apply(this, args);
  };
  window.__level = () => {
    const own = probe.contexts[0];
    if (!own || own.context.state !== 'running') return -Infinity;
    const wave = new Float32Array(own.meter.fftSize);
    own.meter.getFloatTimeDomainData(wave);
    return 10 * Math.log10(wave.reduce((sum, x) => sum + x * x, 0) / wave.length + 1e-12);
  };
}

const browser = await chromium.launch({ channel: 'chrome' });

async function open(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(BASE_URL);
  await page.locator('[data-testid="shell-start"], [data-testid="shell-continue"]').waitFor();
  const click = (id) => page.getByTestId(id).click();
  const probe = () =>
    page.evaluate(() => ({
      contexts: window.__sound.contexts.length,
      state: window.__sound.contexts[0]?.context.state ?? 'none',
      started: [...window.__sound.started],
      looping: window.__sound.loops.filter((s) => window.__sound.live.has(s)).length,
      level: window.__level(),
    }));
  /** 조건이 맞을 때까지 기다린다. 끝내 맞지 않으면 마지막 값을 돌려준다. */
  const until = async (predicate, limit = 6000) => {
    const end = Date.now() + limit;
    let p = await probe();
    while (!predicate(p) && Date.now() < end) {
      await page.waitForTimeout(100);
      p = await probe();
    }
    return p;
  };
  /** 행동을 하고 새로 시작된 소리를 본다. */
  const heard = async (what, action, expected) => {
    const before = (await probe()).started.length;
    await action();
    const p = await until((x) => x.started.length >= before + expected.length, 3000);
    await page.waitForTimeout(150);
    const got = (await probe()).started.slice(before);
    report(got.join() === expected.join(), `${what}: ${expected.join(' → ') || '소리 없음'}`, got.join() === expected.join() ? '' : `나온 소리 ${got.join() || '없음'}`);
    return p;
  };
  return { page, click, probe, until, heard };
}

const newContext = async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(instrument);
  return context;
};
const checked = (t, kind) => t.page.getByTestId(`sound-${kind}`).getAttribute('aria-checked');
const db = (x) => (Number.isFinite(x) ? `${x.toFixed(1)}dB` : '무음');
const meets = (flags, x) => (x.requires ?? []).every((f) => flags.includes(f));
const state = (t) =>
  t.page.evaluate(
    (prefix) => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith(prefix))) ?? 'null'),
    `case-file:${game.caseId}:`,
  );

/** 끝까지 간다. each는 지금 상태에서 할 다른 행동을 끼워 넣는 자리다. */
async function playToEnd(t, each = async () => {}) {
  for (let i = 0; i < game.stages.length; i++) {
    while (await t.page.getByTestId('st-next').count()) {
      await t.click('st-next');
      await each();
    }
    if (game.stages[i].beats.some((b) => b.type === 'vote')) {
      for (let s = await state(t); s.votesUsed < game.rules.voteCount; s = await state(t)) {
        const secret = game.secrets.find((x) => !s.revealedSecrets.some((r) => r.secretId === x.id));
        await t.click(`st-vote-suspect-${secret.suspectId}`);
        await t.click(`st-vote-probe-${secret.id}`);
        await t.click('st-vote-submit');
        await t.click('st-vote-confirm');
        await t.page.waitForTimeout(100);
      }
    }
    if (i === game.stages.length - 1) return;
    await t.click('st-advance');
    if (await t.page.getByTestId('st-advance-confirm').count()) await t.click('st-advance-confirm');
    await t.page.getByTestId('st-stage-number').filter({ hasText: String(i + 2) }).waitFor();
  }
}

async function accuse(t, pick) {
  for (const axis of ['culprit', 'motive', 'method']) await t.page.getByTestId(`fn-${axis}-${pick[axis]}`).check();
  await t.click('fn-submit');
  await t.click('fn-confirm');
}

const { solution, motives, methods } = game.accusation;
const wrongPick = {
  culprit: game.suspects.find((s) => s.id !== solution.culprit).id,
  motive: motives.find((m) => m.id !== solution.motive).id,
  method: methods.find((m) => m.id !== solution.method).id,
};

/** 첫 클릭, 끄고 켜기, 새로고침, 탭 가리기 */
async function playback() {
  const context = await newContext();
  const t = await open(context);
  await t.page.waitForTimeout(500);
  let p = await t.probe();
  report(p.contexts === 0 && p.started.length === 0, '누르기 전에는 소리를 내지 않는다');
  report((await checked(t, 'effects')) === 'true' && (await checked(t, 'music')) === 'true', '처음에는 효과음과 배경음이 모두 켜짐이다');

  await t.click('shell-start');
  p = await t.until((x) => x.state === 'running' && x.looping === 1 && x.started.includes('start.mp3'));
  report(p.state === 'running' && p.started.includes('start.mp3'), '첫 클릭 뒤 재생 상태가 되고 시작 소리가 난다', p.state);
  report(p.looping === 1, '배경음이 반복 재생된다');
  await t.page.waitForTimeout(4500);
  p = await t.probe();
  report(p.level > -60 && p.level < -15, '배경음의 파형이 출력에 나온다', db(p.level));

  // 브라우저가 푼 소리에서 반복 지점을 잰다.
  const seam = await t.page.evaluate(() => {
    const { buffer, loopStart, loopEnd } = window.__sound.loops[0];
    const x = buffer.getChannelData(0);
    const from = Math.round(loopStart * buffer.sampleRate);
    const to = Math.round(loopEnd * buffer.sampleRate);
    let usual = 0;
    for (let i = 1; i < x.length; i++) usual = Math.max(usual, Math.abs(x[i] - x[i - 1]));
    let gap = 0;
    let signal = 0;
    for (let i = -2000; i < 2000; i++) {
      gap += (x[from + i] - x[to + i]) ** 2;
      signal += x[from + i] ** 2;
    }
    return { duration: buffer.duration, loop: loopEnd - loopStart, jump: Math.abs(x[from] - x[to - 1]), usual, difference: 10 * Math.log10(gap / signal) };
  });
  report(
    seam.loop === 64 && seam.jump <= seam.usual && seam.difference < -20,
    '브라우저가 푼 배경음의 끝과 처음이 이어진다',
    `차이 ${seam.jump.toFixed(5)}, 평소의 가장 큰 차이 ${seam.usual.toFixed(5)}, 어긋남 ${seam.difference.toFixed(1)}dB`,
  );

  await t.click('sound-music');
  p = await t.until((x) => x.looping === 0 && x.level < -80);
  report(p.looping === 0 && p.level < -80, '배경음을 끄면 멈춘다', db(p.level));
  report((await checked(t, 'music')) === 'false' && (await checked(t, 'effects')) === 'true', '배경음만 꺼짐으로 읽힌다');
  await t.heard('배경음을 꺼도 효과음은 난다', () => t.click('st-next'), [(await firstBeatSound(t))]);

  await t.click('sound-effects');
  await t.heard('효과음을 끄면 나지 않는다', () => t.click('st-next'), []);
  const saved = await t.page.evaluate(() => Object.keys(localStorage));
  report(saved.length === 2, '소리 설정은 진행과 다른 키에 저장된다', saved.join(', '));

  await t.page.reload();
  await t.page.getByTestId('shell-continue').waitFor();
  report((await checked(t, 'effects')) === 'false' && (await checked(t, 'music')) === 'false', '새로고침 뒤에도 둘 다 꺼짐이다');
  await t.click('shell-continue');
  await t.page.waitForTimeout(1000);
  p = await t.probe();
  report(p.started.length === 0, '꺼 둔 채 들어가면 아무 소리도 시작하지 않는다');
  t.page.once('dialog', (d) => d.accept());
  await t.click('sh-reset');
  report((await checked(t, 'effects')) === 'false' && (await checked(t, 'music')) === 'false', '진행 기록을 지워도 소리 설정은 남는다');

  await t.page.getByTestId('sound-music').focus();
  await t.page.keyboard.press('Space');
  p = await t.until((x) => x.looping === 1 && x.level > -60);
  report(p.looping === 1 && (await checked(t, 'music')) === 'true', '키보드로 배경음을 다시 켠다', db(p.level));

  // 헤드리스 브라우저는 탭을 가려도 알리지 않으므로 값을 바꾸고 알림을 보낸다.
  const hide = (hidden) =>
    t.page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  p = await t.until((x) => x.state === 'suspended');
  report(p.state === 'suspended', '탭이 가려지면 멈춘다', p.state);
  await hide(false);
  p = await t.until((x) => x.state === 'running' && x.level > -60);
  report(p.state === 'running' && p.level > -60, '탭으로 돌아오면 이어서 난다', db(p.level));
  await context.close();
}

/** 첫 '다음 장면'이 새 증거를 함께 여는지는 사건에 달렸다. */
async function firstBeatSound(t) {
  const { flags } = await state(t);
  const next = [...flags, `beat:${game.stages[0].beats[1].id}`];
  const count = (list) => game.evidence.filter((e) => meets(list, e)).length;
  return count(next) > count(flags) ? 'evidence.mp3' : 'page.mp3';
}

/** 게임의 순간마다 맞는 소리가 나는지. 실패 결말까지 간다. */
async function moments() {
  const context = await newContext();
  const t = await open(context);
  await t.click('shell-start');
  await t.until((x) => x.started.includes('start.mp3') && x.looping === 1);

  await t.click('st-hint');
  await t.heard('힌트', () => t.click('st-hint-confirm'), ['hint.mp3']);
  await playToEnd(t);
  const all = (await t.probe()).started;
  for (const file of ['page.mp3', 'evidence.mp3', 'stage.mp3', 'seal.mp3']) report(all.includes(file), `진행하는 동안 ${file}이 난다`);

  await t.click('sh-nav-board');
  await t.heard('증거 열기', () => t.page.locator('[data-testid^="bd-evidence-"]').first().click(), ['card.mp3']);
  await t.click('sheet-close');

  await t.click('sh-nav-interrogation');
  const { flags } = await state(t);
  const suspect = game.suspects.find((s) => s.questions.some((q) => meets(flags, q) && !q.grants?.length));
  const question = suspect.questions.find((q) => meets(flags, q) && !q.grants?.length);
  await t.click(`ig-suspect-${suspect.id}`);
  await t.heard('질문', () => t.click(`ig-question-${question.id}`), ['question.mp3']);

  const evidence = (id) => game.evidence.find((e) => e.id === id);
  const firstItem = (e) => e.items?.find((i) => meets(flags, i))?.id;
  const hit = game.contradictions
    .flatMap((c) => c.accepts.map((a) => ({ ...c, ...a })))
    .find((c) => {
      const statement = game.suspects.find((s) => s.id === c.suspectId).statements.find((s) => s.id === c.statementId);
      const item = c.itemId && evidence(c.evidenceId).items.find((i) => i.id === c.itemId);
      return meets(flags, c) && meets(flags, statement) && meets(flags, evidence(c.evidenceId)) && (!item || meets(flags, item)) && !flags.includes(statement.retractedBy);
    });
  const accepted = game.contradictions.filter((c) => c.statementId === hit.statementId).flatMap((c) => c.accepts.map((a) => a.evidenceId));
  const wrong = game.evidence.find((e) => meets(flags, e) && !accepted.includes(e.id));
  const present = async (evidenceId, itemId, sounds, what) => {
    await t.click(`ig-suspect-${hit.suspectId}`);
    await t.click(`ig-confront-${hit.statementId}`);
    await t.heard('제시할 증거 고르기', () => t.click(`ig-evidence-${evidenceId}`), ['card.mp3']);
    if (itemId) await t.click(`ig-item-${itemId}`);
    await t.heard(what, () => t.click('ig-present'), sounds);
    await t.click('ig-done');
  };
  await present(wrong.id, firstItem(wrong), ['miss.mp3'], '모순 지적 실패');
  await present(hit.evidenceId, hit.itemId ?? firstItem(evidence(hit.evidenceId)), ['success.mp3'], '모순 지적 성공');

  await t.click('sh-nav-final');
  for (let left = game.rules.retryOnWrongAccusation; left >= 0; left--) {
    await t.heard(left ? '틀린 지목' : '마지막 틀린 지목', () => accuse(t, wrongPick), ['accuse.mp3', left ? 'miss.mp3' : 'ending-failed.mp3']);
  }
  let loudest = -Infinity;
  for (let i = 0; i < 10; i++) {
    await t.page.waitForTimeout(400);
    loudest = Math.max(loudest, (await t.probe()).level);
  }
  report(loudest > -45 && loudest < -6, '결말 소리의 파형이 출력에 나온다', db(loudest));
  await context.close();
}

/** 파일을 못 읽어도 정답 결말까지 간다. */
async function withoutFiles(what, handle) {
  const context = await newContext();
  await context.route('**/assets/audio/**', handle);
  const t = await open(context);
  const errors = [];
  t.page.on('pageerror', (e) => errors.push(e.message));
  await t.click('shell-start');
  await playToEnd(t);
  await t.click('sh-nav-final');
  await accuse(t, solution);
  await t.page.getByTestId('fn-epilogue').waitFor();
  const p = await t.probe();
  report((await state(t)).outcome === 'solved' && errors.length === 0 && p.started.length === 0, `${what} 소리 없이 결말까지 간다`, errors.join(' / '));
  await context.close();
}

/** 정답 결말의 소리 */
async function solved() {
  const context = await newContext();
  const t = await open(context);
  await t.click('shell-start');
  await playToEnd(t);
  await t.click('sh-nav-final');
  await t.heard('정답 지목', () => accuse(t, solution), ['accuse.mp3', 'ending-solved.mp3']);
  await context.close();
}

try {
  for (const file of files) {
    const response = await fetch(new URL(`assets/audio/${file}`, `${BASE_URL}/`));
    if (!response.ok) report(false, `서버에 ${file}이 없다`);
  }
  // 저마다 새 컨텍스트를 쓰므로 동시에 돌려도 서로 섞이지 않는다.
  const results = await Promise.allSettled([
    playback(),
    moments(),
    solved(),
    withoutFiles('소리 파일이 없으면(404)', (route) => route.fulfill({ status: 404 })),
    withoutFiles('소리 요청이 끊기면', (route) => route.abort()),
    withoutFiles('소리 파일이 깨졌으면', (route) => route.fulfill({ status: 200, contentType: 'audio/mpeg', body: 'broken' })),
  ]);
  for (const r of results) if (r.status === 'rejected') report(false, r.reason.message);
} catch (e) {
  report(false, e.message);
} finally {
  await browser.close();
}
process.exitCode = failed ? 1 : 0;
