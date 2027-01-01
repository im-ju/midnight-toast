/**
 * 새 게임부터 최종 지목까지 실제로 눌러 보는 검사.
 *   BASE_URL=http://localhost:4321 node scripts/playthrough.mjs
 *   ... node scripts/playthrough.mjs --selftest   누설 검사가 일부러 넣은 누설을 잡는지만 본다
 * 서버는 띄우지 않는다. 설치된 Chrome을 쓴다.
 * 사건의 글과 id는 src/case/index.ts가 가리키는 JSON에서만 읽는다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4317';
const OUT = process.env.OUT_DIR ?? 'captures/playthrough';
const root = resolve(import.meta.dirname, '..');

const caseIndex = join(root, 'src/case/index.ts');
const jsonPath = /from\s+['"]([^'"]+\.json)['"]/.exec(readFileSync(caseIndex, 'utf8'))?.[1];
if (!jsonPath) throw new Error('src/case/index.ts에서 사건 JSON 경로를 찾지 못했다');
const game = JSON.parse(readFileSync(resolve(dirname(caseIndex), jsonPath), 'utf8'));
const { solution, motives, methods, epilogue, failEpilogue, wrongAxis } = game.accusation;
const attemptsAllowed = 1 + game.rules.retryOnWrongAccusation;
const AXES = ['culprit', 'motive', 'method'];
const SCREENS = ['story', 'board', 'interrogation', 'final'];

/** 블록 안의 글. 다른 곳에도 나오는 글은 누설의 증거가 되지 않으므로 뺀다. */
function stringsOf(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) if (key !== 'type' && key !== 'speaker') stringsOf(v, out);
  }
  return out;
}
const without = (skip) => JSON.stringify(game, (key, v) => (skip.includes(key) ? undefined : v));
const only = (blocks, skip) => stringsOf(blocks).filter((s) => s.length >= 4 && !without(skip).includes(s));
const epilogueText = only(epilogue, ['epilogue']);
const failText = only(failEpilogue, ['failEpilogue']);

const logLines = [];
const log = (line) => {
  logLines.push(line);
  console.log(line);
};

function check(condition, message) {
  if (!condition) throw new Error(message);
}

/** 이 사건의 규칙에는 해당이 없는 경로. 실패로 치지 않는다. */
class Skip extends Error {}

/** 게임을 하나 새로 연다. 새 컨텍스트라 localStorage가 비어 있다. */
async function open(browser, name) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const t = await openTab(context, name);
  check((await t.state()) === null, '시작하기 전에 저장이 생겼다');
  check(!(await t.has('shell-continue')) && !(await t.has('shell-restart')), '저장이 없는데 이어하기가 보인다');
  if (name === '1') await t.shot('start');
  await t.enter('shell-start');
  return t;
}

/** 시작 화면까지 연다. 같은 컨텍스트에서 다시 부르면 저장을 함께 쓰는 새 탭이다. */
async function openTab(context, name, errors = []) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const missingAssets = new Set();
  page.on('pageerror', (e) => errors.push(`페이지 오류: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // 아직 없는 그림은 대체물을 그리는 것이 정상이다. 저장소에 파일이 없는 assets/ 요청만 눈감는다.
    const url = m.location().url;
    const asset = url && /\/(assets\/[^?#]+)/.exec(decodeURIComponent(new URL(url).pathname))?.[1];
    if (asset && /404/.test(m.text()) && !existsSync(join(root, asset))) missingAssets.add(asset);
    else errors.push(`콘솔 오류: ${m.text()} ${url}`);
  });
  await page.goto(BASE_URL);
  await page.locator('[data-testid="shell-start"], [data-testid="shell-continue"]').waitFor();

  const id = (testId) => page.getByTestId(testId);
  const has = async (testId) => (await id(testId).count()) > 0;
  const click = (testId) => id(testId).click();
  const state = () =>
    page.evaluate(
      (prefix) => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith(prefix))) ?? 'null'),
      `case-file:${game.caseId}:`,
    );
  /** 저장은 화면이 바뀐 뒤에 되므로, 상태가 맞으면 DOM도 맞다. */
  async function until(predicate, what) {
    for (let i = 0; i < 100; i++) {
      const s = await state();
      if (s && predicate(s)) return s;
      await page.waitForTimeout(50);
    }
    throw new Error(`상태가 바뀌지 않았다: ${what}`);
  }
  /** 시작 화면의 버튼으로 게임에 들어간다. */
  const enter = async (button) => {
    await click(button);
    if (button === 'shell-restart') await click('shell-restart-confirm');
    await id('sh-nav-story').waitFor();
    await until(() => true, '저장');
  };
  const reload = async () => {
    await page.reload();
    await enter('shell-continue');
  };
  const go = async (screen) => {
    await click(`sh-nav-${screen}`);
    await until((s) => s.screen === screen, `화면 ${screen}`);
  };
  const shot = (file) => page.screenshot({ path: join(OUT, `e2e-${name}-${file}.png`), fullPage: true });

  return { context, page, errors, missingAssets, id, has, click, state, until, enter, reload, go, shot };
}

/** outerHTML과 JSON은 따옴표 등을 바꿔 적으므로, 속성은 원래 글자로, 저장 값은 풀어서도 모은다. */
const dump = (page) =>
  page.evaluate(() => {
    const unpacked = (value) => {
      if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => [k, ...unpacked(v)]);
      return [String(value)];
    };
    const stored = [...Object.entries(localStorage), ...Object.entries(sessionStorage)].flatMap(([key, raw]) => {
      try {
        return [key, raw, ...unpacked(JSON.parse(raw))];
      } catch {
        return [key, raw];
      }
    });
    return [
      document.documentElement.outerHTML,
      document.documentElement.textContent,
      ...[...document.querySelectorAll('*')].flatMap((el) => [...el.attributes].map((a) => a.value)),
      ...stored,
    ].join('\n');
  });

async function noLeak(t, texts, where) {
  const all = await dump(t.page);
  for (const text of texts) check(!all.includes(text), `${where}: 보이면 안 되는 결말 글이 있다`);
}

/** 네 화면을 돌며 결말 글이 없는지 본다. 끝나면 진행 화면으로 돌아온다. */
async function noEpilogueAnywhere(t, where) {
  for (const screen of [...SCREENS.slice(1), 'story']) {
    await t.go(screen);
    await noLeak(t, [...epilogueText, ...failText], `${where} ${screen}`);
  }
}

async function openBeats(t) {
  while (await t.has('st-next')) {
    const { beatCount } = await t.state();
    await t.click('st-next');
    await t.until((s) => s.beatCount > beatCount, '다음 장면');
  }
}

async function vote(t) {
  for (let s = await t.state(); s.votesUsed < game.rules.voteCount; s = await t.state()) {
    const secret = game.secrets.find((x) => !s.revealedSecrets.some((r) => r.secretId === x.id));
    await t.click(`st-vote-suspect-${secret.suspectId}`);
    await t.click(`st-vote-probe-${secret.id}`);
    await t.click('st-vote-submit');
    await t.click('st-vote-confirm');
    await t.until((n) => n.votesUsed > s.votesUsed, '투표');
    check(await t.has(`st-secret-${secret.id}`), '투표 결과가 보이지 않는다');
  }
}

async function request(t) {
  for (let s = await t.state(); s.requestsUsed < game.rules.detectiveRequests; s = await t.state()) {
    const secret = game.secrets.find((x) => !s.revealedSecrets.some((r) => r.secretId === x.id));
    if (!secret) return;
    await t.click(`st-request-${secret.id}`);
    await t.click('st-request-confirm');
    await t.until((n) => n.requestsUsed > s.requestsUsed, '의뢰');
    check(await t.has(`st-secret-${secret.id}`), '의뢰 결과가 보이지 않는다');
  }
}

/** 지금 단계에서 할 일을 마치고 다음 단계로 간다. */
async function finishStage(t) {
  await openBeats(t);
  const { stageIndex } = await t.state();
  const types = game.stages[stageIndex].beats.map((b) => b.type);
  if (types.includes('vote')) await vote(t);
  if (types.includes('requests')) await request(t);
  if (stageIndex === game.stages.length - 1) return;
  await t.click('st-advance');
  if (await t.has('st-advance-confirm')) await t.click('st-advance-confirm');
  await t.until((s) => s.stageIndex === stageIndex + 1, '다음 단계');
}

async function playToEnd(t, onStage) {
  for (let i = 0; i < game.stages.length; i++) {
    await t.until((s) => s.stageIndex === i, `${i + 1}단계`);
    await openBeats(t);
    if (onStage) await onStage(i);
    await finishStage(t);
  }
}

const meets = (flags, x) => (x.requires ?? []).every((f) => flags.includes(f));

async function askQuestions(t) {
  await t.go('interrogation');
  for (const suspect of game.suspects) {
    await t.click(`ig-suspect-${suspect.id}`);
    await t.until((s) => s.selectedSuspectId === suspect.id, '용의자 고르기');
    // 질문이 질문을 열 수 있어 더 물을 것이 없을 때까지 돈다.
    for (;;) {
      const { flags } = await t.state();
      const q = suspect.questions.find((x) => meets(flags, x) && !flags.includes(`asked:${x.id}`));
      if (!q) break;
      await t.click(`ig-question-${q.id}`);
      await t.until((s) => s.flags.includes(`asked:${q.id}`), '질문');
    }
  }
}

async function present(t, { suspectId, statementId, evidenceId, itemId }, kind) {
  await t.click(`ig-suspect-${suspectId}`);
  await t.click(`ig-confront-${statementId}`);
  await t.click(`ig-evidence-${evidenceId}`);
  if (itemId) await t.click(`ig-item-${itemId}`);
  const before = (await t.state()).log.length;
  await t.click('ig-present');
  const s = await t.until((n) => n.log.length > before, '증거 제시');
  check(s.log.at(-1).kind === kind, `제시 결과가 ${kind}가 아니다`);
  check(await t.has(`ig-outcome-${kind}`), '제시 결과 화면이 없다');
  await t.click('ig-done');
}

/** 지금 상태에서 제시할 수 있는 조합으로 성공 1회와 실패 1회를 만든다. */
async function contradictions(t) {
  const { flags } = await t.state();
  const evidenceOf = (id) => game.evidence.find((e) => e.id === id);
  const firstItem = (e) => (e.items ?? []).find((i) => meets(flags, i))?.id;
  const usable = (c) => {
    const suspect = game.suspects.find((s) => s.id === c.suspectId);
    const statement = suspect.statements.find((s) => s.id === c.statementId);
    if (!meets(flags, c) || !meets(flags, statement)) return undefined;
    if (statement.retractedBy && flags.includes(statement.retractedBy)) return undefined;
    for (const a of c.accepts) {
      const e = evidenceOf(a.evidenceId);
      if (!meets(flags, e) || (a.itemId && !meets(flags, e.items.find((i) => i.id === a.itemId)))) continue;
      const itemId = a.itemId ?? firstItem(e);
      return { suspectId: c.suspectId, statementId: c.statementId, evidenceId: e.id, itemId };
    }
  };
  const hit = game.contradictions.map(usable).find(Boolean);
  check(hit, '마지막 단계에서 지적할 수 있는 모순이 없다');

  // 실패: 같은 진술에 어느 모순도 받지 않는 증거를 댄다.
  const accepted = new Set(
    game.contradictions.filter((c) => c.statementId === hit.statementId).flatMap((c) => c.accepts.map((a) => a.evidenceId)),
  );
  const wrong = game.evidence.find((e) => meets(flags, e) && !accepted.has(e.id));
  check(wrong, '틀린 지적에 쓸 증거가 없다');
  await present(t, { ...hit, evidenceId: wrong.id, itemId: firstItem(wrong) }, 'miss');
  await present(t, hit, 'contradiction');
}

const choices = {
  culprit: game.suspects.map((s) => s.id),
  motive: motives.map((m) => m.id),
  method: methods.map((m) => m.id),
};
const wrongChoice = (axis, nth = 0) => {
  const list = choices[axis].filter((x) => x !== solution[axis]);
  return list[nth % list.length];
};

/** 고르지 않은 선택지들의 마크업이 서로 같은지 본다. 정답에만 붙는 표시가 있으면 달라진다. */
async function noMarkOnSolution(t) {
  for (const axis of AXES) {
    const shapes = await t.page.locator(`input[name="fn-${axis}"]`).evaluateAll((inputs) =>
      inputs.map((input) => ({
        id: input.value,
        checked: input.checked,
        shape: [input.closest('label'), ...input.closest('label').querySelectorAll('*')]
          .map((el) => `${el.tagName}.${el.getAttribute('class')}[${el.getAttributeNames().sort()}]`)
          .join('>'),
      })),
    );
    const idle = shapes.filter((x) => !x.checked);
    const answer = idle.find((x) => x.id === solution[axis]);
    const others = idle.filter((x) => x !== answer);
    if (answer && others.length) {
      check(others.some((x) => x.shape === answer.shape), `최종 추리 ${axis}: 정답 선택지의 마크업만 다르다`);
    }
  }
}

async function accuse(t, pick) {
  const { accusations } = await t.state();
  for (const axis of AXES) await t.id(`fn-${axis}-${pick[axis]}`).check();
  await t.click('fn-submit');
  await t.click('fn-confirm');
  return t.until((s) => s.accusations.length > accusations.length, '지목');
}

async function expectSolved(t) {
  const s = await t.state();
  check(s.outcome === 'solved', '정답인데 solved가 아니다');
  await t.id('fn-outcome').waitFor();
  const shown = await t.id('fn-epilogue').textContent();
  for (const text of epilogueText) check(shown.includes(text), '결말 글이 보이지 않는다');
  const rank = await t.id('fn-rank').textContent();
  check(game.grading.ranks.some((r) => rank.includes(r.title)), '등급이 보이지 않는다');
}

async function noOverflow(t, where) {
  const { scrollWidth, clientWidth } = await t.page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  check(scrollWidth <= clientWidth, `${where}: 가로 스크롤 ${scrollWidth} > ${clientWidth}`);
}

async function narrow(t, label) {
  await t.page.setViewportSize({ width: 390, height: 844 });
  for (const screen of [...SCREENS.slice(1), 'story']) {
    await t.go(screen);
    await t.shot(`390-${label}-${screen}`);
    await noOverflow(t, `390px ${label} ${screen}`);
  }
  await t.page.setViewportSize({ width: 1440, height: 900 });
}

const paths = {
  async '1 첫 지목 정답'(t) {
    await narrow(t, 'start');
    await playToEnd(t, async (i) => {
      await t.shot(`stage-${i + 1}`);
      await noEpilogueAnywhere(t, `${i + 1}단계`);
    });
    await askQuestions(t);
    await contradictions(t);
    await narrow(t, 'end');
    await t.go('final');
    await noMarkOnSolution(t);
    await noLeak(t, [...epilogueText, ...failText], '지목 전');
    await t.shot('accuse');
    for (const axis of AXES) await t.id(`fn-${axis}-${solution[axis]}`).check();
    await t.page.evaluate(() => scrollTo(0, 0));
    await expect(t.id('fn-submit')).toBeInViewport({ ratio: 1 });
    await accuse(t, solution);
    await expectSolved(t);
    await t.shot('result');
    await t.go('story');
    check((await t.page.locator('.st-progress [aria-current]').count()) === 0, '결말 뒤에도 진행 중인 단계가 있다');
    await t.go('final');
    await t.page.setViewportSize({ width: 390, height: 844 });
    await noOverflow(t, '390px 결말');
  },

  async '2 오답 뒤 재시도 정답'(t) {
    if (attemptsAllowed < 2) throw new Skip('이 사건은 재시도가 없다');
    await playToEnd(t);
    await t.go('final');
    const s = await accuse(t, { ...solution, culprit: wrongChoice('culprit') });
    check(s.outcome === null, '한 번 틀렸는데 결말이 났다');
    await t.id('fn-feedback').waitFor();
    const feedback = await t.id('fn-feedback').textContent();
    check(feedback.includes(wrongAxis.culprit), '틀린 축 안내가 없다');
    check(await t.has('fn-wrong-culprit'), '틀린 축 표시가 없다');
    check(!(await t.has('fn-wrong-motive')) && !(await t.has('fn-wrong-method')), '맞은 축까지 틀렸다고 한다');
    check(!(await t.has('fn-epilogue')), '오답 뒤에 결말이 보인다');
    await noLeak(t, [...epilogueText, ...failText], '오답 뒤');
    await noMarkOnSolution(t);
    await t.shot('wrong');
    await accuse(t, solution);
    await expectSolved(t);
  },

  async '3 끝까지 오답'(t) {
    await playToEnd(t);
    await t.go('final');
    for (let n = 0; n < attemptsAllowed; n++) {
      await accuse(t, { culprit: wrongChoice('culprit', n), motive: wrongChoice('motive', n), method: wrongChoice('method', n) });
    }
    check((await t.state()).outcome === 'failed', '실패 결말이 아니다');
    await t.id('fn-epilogue').waitFor();
    const shown = await t.id('fn-epilogue').textContent();
    for (const text of failText) check(shown.includes(text), '실패 결말 글이 보이지 않는다');
    await t.shot('failed');
    check((await t.page.locator('.fn-tag-right, input[name^="fn-"]').count()) === 0, '실패 화면에 선택지나 맞음 표시가 있다');
    await noLeak(t, epilogueText, '실패 결말');
    // 정답 동기·수법은 고른 적이 없으므로 id도 이름도 남아 있으면 안 된다.
    const all = await dump(t.page);
    for (const [axis, list] of [['motive', motives], ['method', methods]]) {
      const { id, label } = list.find((x) => x.id === solution[axis]);
      for (const needle of [id, label]) {
        const elsewhere = JSON.stringify([game.accusation.failEpilogue, game.grading.failRank]).includes(needle);
        check(elsewhere || !new RegExp(`${RegExp.escape(needle)}(?![\\w-])`).test(all), `실패 결말: 정답 ${axis}가 남아 있다`);
      }
    }
    await t.reload();
    await t.id('fn-epilogue').waitFor();
    await noLeak(t, epilogueText, '실패 결말 새로고침');
  },

  async '4 단계 중간 새로고침'(t) {
    const target = Math.min(3, game.stages.length - 1);
    for (let i = 0; i < target; i++) await finishStage(t);
    await t.until((s) => s.stageIndex === target, `${target + 1}단계`);
    if (await t.has('st-next')) {
      await t.click('st-next');
      await t.until((s) => s.beatCount === 2, '둘째 장면');
    }
    const snapshot = async () => {
      const { stageIndex, beatCount, flags, screen } = await t.state();
      const beats = await t.page.locator('[data-testid^="st-beat-"]').evaluateAll((els) => els.map((e) => e.dataset.testid));
      return JSON.stringify({ stageIndex, beatCount, flags, screen, beats });
    };
    const before = await snapshot();
    await t.reload();
    check((await snapshot()) === before, '새로고침 뒤의 단계, 장면, 플래그가 다르다');
    await t.shot('reload');
    await noEpilogueAnywhere(t, '새로고침 뒤');
    await finishStage(t);
  },

  async '5 시작 화면과 두 탭'(t) {
    await finishStage(t);
    const second = Math.min(1, game.stages.length - 1);
    await t.until((s) => s.stageIndex === second, '다음 단계');

    const other = await openTab(t.context, '5', t.errors);
    check(!(await other.has('shell-start')), '저장이 있는데 새 시작만 보인다');
    await noLeak(other, [...epilogueText, ...failText], '시작 화면');
    await other.shot('start-saved');
    await other.page.setViewportSize({ width: 390, height: 844 });
    await noOverflow(other, '390px 시작 화면');
    await other.shot('390-start-saved');
    await other.page.setViewportSize({ width: 1440, height: 900 });
    await other.enter('shell-continue');
    check((await other.state()).stageIndex === second, '이어하기가 저장된 단계가 아니다');

    // 진행은 두 탭이 함께 가고, 보고 있는 화면과 열린 창은 저마다 남는다.
    await t.go('board');
    const { flags } = await t.state();
    const seen = game.evidence.find((e) => meets(flags, e));
    await t.click(`bd-evidence-${seen.id}`);
    await t.id('sheet').waitFor();
    await other.go('interrogation');
    const suspect = game.suspects.at(-1);
    await other.click(`ig-suspect-${suspect.id}`);
    const question = suspect.questions.find((q) => meets(flags, q));
    if (question) {
      await other.click(`ig-question-${question.id}`);
      await other.until((s) => s.flags.includes(`asked:${question.id}`), '다른 탭의 질문');
    }
    await t.page.waitForTimeout(300);
    check(await t.has('sheet'), '다른 탭의 조작에 열어 둔 창이 닫혔다');
    await t.click('sheet-close');
    check(await t.page.locator('[data-testid="sh-nav-board"][aria-current="page"]').count(), '다른 탭의 화면을 따라갔다');
    await t.go('story');
    if (await t.has('st-next')) {
      await t.click('st-next');
      await t.until((s) => s.beatCount === 2, '이 탭의 다음 장면');
    }
    if (question) check((await t.state()).flags.includes(`asked:${question.id}`), '다른 탭의 진행이 사라졌다');
    check(await other.page.locator('[data-testid="sh-nav-interrogation"][aria-current="page"]').count(), '이 탭의 화면을 따라왔다');
    await t.page.waitForTimeout(500);
    const settled = JSON.stringify(await t.state());
    await t.page.waitForTimeout(500);
    check(JSON.stringify(await t.state()) === settled, '두 탭이 저장을 계속 주고받는다');

    await other.page.reload();
    await other.enter('shell-restart');
    await other.until((s) => s.stageIndex === 0 && s.beatCount === 1 && s.log.length === 0, '처음부터');
    await t.id(`st-beat-${game.stages[0].beats[0].id}`).waitFor();
    check((await t.page.locator('[data-testid^="st-beat-"]').count()) === 1, '다른 탭이 처음으로 돌아오지 않았다');
    if (!(await t.has('st-next'))) return;
    // 같은 단계 안에서 처음으로 돌아가면 '새 장면이 열렸다'는 알림도 사라져야 한다.
    const notice = () => t.page.locator('.st-screen > [role="status"]').textContent();
    await t.click('st-next');
    await t.until((s) => s.beatCount === 2, '둘째 장면');
    check((await notice()) !== '', '새 장면 알림이 없다');
    await other.page.reload();
    await other.enter('shell-restart');
    await t.id(`st-beat-${game.stages[0].beats[1].id}`).waitFor({ state: 'detached' });
    check((await notice()) === '', '지난 장면 알림이 남아 있다');
  },
};

/** 결말 글 한 줄을 여러 자리에 일부러 넣고, noLeak이 그때마다 실패하는지 본다. */
async function selftest(browser) {
  const places = {
    '글자': (text) => document.body.append(Object.assign(document.createElement('p'), { textContent: text })),
    '속성': (text) => document.body.setAttribute('data-leak', text),
    '주석': (text) => document.body.append(document.createComment(text)),
    localStorage: (text) => localStorage.setItem('leak', JSON.stringify({ text })),
    sessionStorage: (text) => sessionStorage.setItem('leak', text),
  };
  const texts = [...epilogueText, ...failText];
  const lines = [epilogueText[0], failText[0]].filter(Boolean);
  // 데이터에 없을 수도 있는, 따옴표가 든 결말 글
  const quoted = '점검용 "따옴표" <꺾쇠> & 결말';
  const rows = [];
  for (const [place, inject] of Object.entries(places)) {
    for (const line of [...lines, quoted]) {
      const t = await open(browser, 'selftest');
      // 넣기 전에는 통과해야 뒤의 실패가 넣은 글 때문이다.
      await noLeak(t, [...texts, quoted], '넣기 전');
      await t.page.evaluate(inject, line);
      const caught = await noLeak(t, [...texts, quoted], '넣은 뒤').then(
        () => false,
        (e) => e.message.includes('결말 글'),
      );
      rows.push({ name: `누설 감지 ${place} "${line}"`, problems: caught ? [] : ['잡지 못했다'] });
      await t.context.close();
    }
  }
  return rows;
}

mkdirSync(OUT, { recursive: true });
log(`대상 ${BASE_URL}, 사건 ${game.caseId}, ${game.stages.length}단계`);
if (!epilogueText.length) log('주의: 결말에만 있는 글이 없어 누설 검사가 비어 있다');

const browser = await chromium.launch({ channel: 'chrome' });
const results = [];
const missing = new Set();
const selftestOnly = process.argv.includes('--selftest');
if (selftestOnly) {
  check(epilogueText.length && failText.length, '결말에만 있는 글이 없어 점검할 수 없다');
  results.push(...(await selftest(browser)));
}
// 경로마다 컨텍스트가 따로라 저장이 섞이지 않는다. 동시에 돌린다.
const runPath = async ([name, run]) => {
  const t = await open(browser, name[0]);
  let failure;
  let skipped;
  try {
    await run(t);
  } catch (e) {
    if (e instanceof Skip) skipped = e.message;
    else failure = e.message.split('\n').slice(0, 6).join(' / ');
    if (failure) await t.shot('fail').catch(() => {});
  }
  const problems = [...(failure ? [failure] : []), ...new Set(t.errors)];
  t.missingAssets.forEach((a) => missing.add(a));
  await t.context.close();
  return { name, problems, skipped };
};
if (!selftestOnly) results.push(...(await Promise.all(Object.entries(paths).map(runPath))));
await browser.close();

if (missing.size) log(`파일이 없어 대체물을 그린 그림 ${missing.size}개(실패로 치지 않음): ${[...missing].join(', ')}`);
for (const { name, problems, skipped } of results) {
  if (problems.length) log(`실패  ${name}: ${problems.join(' | ')}`);
  else log(skipped ? `건너뜀  ${name}: ${skipped}` : `통과  ${name}`);
}
writeFileSync(join(OUT, selftestOnly ? 'selftest.log' : 'playthrough.log'), `${logLines.join('\n')}\n`);
process.exit(results.some((r) => r.problems.length) ? 1 : 0);
