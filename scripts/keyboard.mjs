/**
 * 키보드만으로 새 게임부터 결말까지 가는 검사.
 *   BASE_URL=http://localhost:4361 node scripts/keyboard.mjs
 * 누르는 키는 Tab, Shift+Tab, Enter, Space, 화살표, Esc뿐이다. 서버는 띄우지 않는다. 설치된 Chrome을 쓴다.
 * 사건의 글과 id는 src/case/index.ts가 가리키는 JSON에서만 읽는다.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4317';
const OUT = process.env.OUT_DIR ?? 'captures/keyboard';
const root = resolve(import.meta.dirname, '..');
const caseIndex = join(root, 'src/case/index.ts');
const jsonPath = /from\s+['"]([^'"]+\.json)['"]/.exec(readFileSync(caseIndex, 'utf8'))?.[1];
if (!jsonPath) throw new Error('src/case/index.ts에서 사건 JSON 경로를 찾지 못했다');
const game = JSON.parse(readFileSync(resolve(dirname(caseIndex), jsonPath), 'utf8'));

mkdirSync(OUT, { recursive: true });
const lines = [];
const log = (line) => {
  lines.push(line);
  console.log(line);
};
/** 같은 문제는 한 번만 적는다. 검사는 계속한다. */
const failures = new Set();
const fail = (message) => {
  if (failures.has(message)) return;
  failures.add(message);
  log(`실패  ${message}`);
};
const expect = (ok, message) => ok || fail(message);

const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await context.addInitScript(() => {
  window.__scrolls = [];
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (options) {
    window.__scrolls.push(options?.behavior ?? 'auto');
    return original.call(this, options);
  };
  // 이미 있던 알림 영역의 글이 바뀐 것만 모은다. 새로 끼워 넣은 영역은 낭독기가 놓칠 수 있다.
  window.__said = [];
  const live = '[aria-live], [role="status"], [role="alert"]';
  new MutationObserver((records) => {
    for (const r of records) {
      const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      const region = el?.closest(live);
      const text = region?.textContent.trim();
      if (text) window.__said.push(text);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
});
const page = await context.newPage();
page.setDefaultTimeout(8000);
page.on('pageerror', (e) => fail(`페이지 오류: ${e.message}`));

const state = () =>
  page.evaluate(
    (prefix) => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith(prefix))) ?? 'null'),
    `case-file:${game.caseId}:`,
  );
async function until(predicate, what) {
  for (let i = 0; i < 100; i++) {
    const s = await state();
    if (s && predicate(s)) return s;
    await page.waitForTimeout(50);
  }
  throw new Error(`상태가 바뀌지 않았다: ${what}`);
}
/** effect와 다시 그리기가 끝날 시간 */
const settle = () => page.waitForTimeout(80);
const exists = async (testId) => (await page.getByTestId(testId).count()) > 0;

/** 지금 초점의 모습 */
const focused = () =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
    const ringed = (x) => {
      if (!x) return false;
      const s = getComputedStyle(x);
      return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
    };
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const hidden = box.width < 4 || box.height < 4 || Number(style.opacity) === 0;
    const label = el.closest('label');
    return {
      testId: el.dataset.testid ?? '',
      tag: el.tagName.toLowerCase(),
      name: el.getAttribute('name') ?? '',
      where: el.dataset.testid || `${el.tagName.toLowerCase()}.${el.className}`,
      visible: (!hidden && ringed(el)) || ringed(label),
      // 스크립트가 옮긴 제목에는 테두리를 요구하지 않는다.
      heading: /^H[1-6]$/.test(el.tagName) && el.tabIndex === -1,
      inDialog: !!el.closest('dialog[open]'),
    };
  });

/** 키를 누른 뒤 초점이 body로 떨어지지 않았는지, 보이는지 본다. */
async function checkFocus(after) {
  const f = await focused();
  if (!f) return fail(`${after}: 초점이 body로 떨어졌다`);
  if (!f.heading) expect(f.visible, `${after}: 초점 표시가 보이지 않는다 (${f.where.replace(/-[^-]+$/, '-*')})`);
}

async function press(key, after) {
  await page.keyboard.press(key);
  await settle();
  if (after) await checkFocus(after);
}

/** Tab으로 data-testid까지 간다. 라디오 묶음은 Tab으로 들어가 화살표로 고른다. */
async function tabTo(testId, key = 'Tab') {
  const target = page.getByTestId(testId);
  await target.waitFor({ state: 'attached' });
  const radioName = await target.evaluate((el) => (el.type === 'radio' ? el.name : ''));
  for (let i = 0; i < 300; i++) {
    const f = await focused();
    if (f && !f.heading) expect(f.visible, `Tab 이동: 초점 표시가 보이지 않는다 (${f.tag} ${f.where.replace(/-[^-]+$/, '-*')})`);
    if (f?.testId === testId) return;
    if (radioName && f?.name === radioName) {
      for (let j = 0; j < 30 && (await focused())?.testId !== testId; j++) await page.keyboard.press('ArrowDown');
      if ((await focused())?.testId === testId) return;
    }
    await page.keyboard.press(key);
  }
  throw new Error(`키보드로 갈 수 없다: ${testId}`);
}

async function activate(testId, key = 'Enter') {
  await tabTo(testId);
  await press(key);
}

async function choose(testId) {
  await tabTo(testId);
  if (!(await page.getByTestId(testId).isChecked())) await press('Space');
  expect(await page.getByTestId(testId).isChecked(), `라디오를 키보드로 고를 수 없다: ${testId}`);
}

const said = () => page.evaluate(() => window.__said.length);
async function expectSaid(before, what) {
  expect((await said()) > before, `${what}: 화면 낭독기에 알려지지 않는다`);
}

/** 이름, 대체 글, 제목 단계 */
async function audit(where) {
  const problems = await page.evaluate(() => {
    const out = [];
    const rendered = (el) => el.getClientRects().length > 0;
    const textOf = (el) => {
      if (el.nodeType === 3) return el.textContent;
      if (el.nodeType !== 1 || el.getAttribute('aria-hidden') === 'true') return '';
      if (el.hasAttribute('aria-label')) return el.getAttribute('aria-label');
      if (el.tagName === 'IMG') return el.alt;
      return [...el.childNodes].map(textOf).join(' ');
    };
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea, summary, [role="button"]')) {
      if (!rendered(el)) continue;
      const by = (el.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join('');
      const labels = [...(el.labels ?? [])].map(textOf).join('');
      const name = el.getAttribute('aria-label') || by || labels || textOf(el) || el.title;
      if (!name.trim()) out.push(`이름 없는 조작 요소: ${el.tagName} ${el.className}`);
    }
    for (const img of document.querySelectorAll('img:not([alt])')) out.push(`alt 없는 그림: ${img.className}`);
    for (const svg of document.querySelectorAll('svg')) {
      if (!svg.closest('[aria-hidden="true"]') && !svg.getAttribute('aria-label')) out.push('대체 글 없는 svg');
    }
    const scope = document.querySelector('dialog[open]') ?? document;
    let previous = scope === document ? 0 : 1;
    for (const h of scope.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      if (!rendered(h)) continue;
      const level = Number(h.tagName[1]);
      if (level > previous + 1) out.push(`제목 단계가 건너뛴다: h${previous} 다음 h${level} (${h.parentElement.className})`);
      previous = level;
    }
    if (document.documentElement.lang !== 'ko') out.push('html lang이 ko가 아니다');
    if (getComputedStyle(document.documentElement).scrollBehavior === 'smooth') out.push('움직임 줄이기인데 scroll-behavior가 smooth다');
    return out;
  });
  problems.forEach((p) => fail(`${where}: ${p}`));
}

/** 열린 창: 초점이 안에 있고, 새지 않고, Esc로 닫히고, 연 버튼으로 돌아간다. 확인한 뒤 다시 연다. */
async function checkDialog(openerId) {
  const inside = async () => (await focused())?.inDialog === true;
  expect(await inside(), `${openerId} 창: 열렸는데 초점이 창 밖이다`);
  await audit(`${openerId} 창`);
  const count = await page.locator('dialog[open] :is(button, input, summary, [tabindex="0"])').count();
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < count + 2; i++) {
      await page.keyboard.press(key);
      if (!(await inside())) {
        fail(`${openerId} 창: ${key}에서 초점이 창 밖으로 샌다`);
        break;
      }
      await checkFocus(`${openerId} 창 ${key}`);
    }
  }
  await press('Escape', `${openerId} 창 Esc`);
  expect((await page.locator('dialog[open]').count()) === 0, `${openerId} 창: Esc로 닫히지 않는다`);
  expect((await focused())?.testId === openerId, `${openerId} 창: 닫은 뒤 연 버튼으로 돌아가지 않는다`);
  await activate(openerId);
}

/** 화면을 바꾸면 초점이 새 화면의 제목이나 그 안의 조작 요소로 간다. */
async function expectFocusOnScreen(what) {
  await settle();
  const ok = await page.evaluate(() => {
    const el = document.activeElement;
    return !!el?.closest('main') && el !== document.body;
  });
  expect(ok, `${what}: 화면이 바뀐 뒤 초점이 새 화면으로 가지 않는다`);
}

async function go(screen) {
  // 상단 메뉴는 앞쪽에 있으므로 거꾸로 가는 편이 가깝다.
  await tabTo(`sh-nav-${screen}`, 'Shift+Tab');
  await press('Enter');
  await until((s) => s.screen === screen, `화면 ${screen}`);
  await expectFocusOnScreen(`${screen} 화면으로`);
  await audit(screen);
}

const meets = (flags, x) => (x.requires ?? []).every((f) => flags.includes(f));
const hiddenSecret = async () => {
  const s = await state();
  return game.secrets.find((x) => !s.revealedSecrets.some((r) => r.secretId === x.id));
};

let requested = false;
let hinted = false;
let openedEvidence = false;

async function playStage(index) {
  await until((s) => s.stageIndex === index, `${index + 1}단계`);
  await audit(`${index + 1}단계`);
  while (await exists('st-next')) {
    const { beatCount } = await state();
    const before = await said();
    await activate('st-next');
    await until((s) => s.beatCount > beatCount, '다음 장면');
    await checkFocus('다음 장면');
    await expectSaid(before, '새 장면');
  }
  await audit(`${index + 1}단계 장면 모두`);

  const card = page.locator('[data-testid^="st-evidence-"]').first();
  if (!openedEvidence && (await card.count())) {
    const cardId = await card.getAttribute('data-testid');
    await activate(cardId);
    await checkDialog(cardId);
    await press('Escape', '증거 상세 닫기');
    openedEvidence = true;
  }

  if (!hinted && (await exists('st-hint'))) {
    await activate('st-hint');
    await checkDialog('st-hint');
    await activate('st-hint-confirm');
    await until((s) => s.hintsUsed === 1, '힌트');
    await checkFocus('힌트를 연 뒤');
    hinted = true;
  }

  const types = game.stages[index].beats.map((b) => b.type);
  if (types.includes('vote')) {
    for (let s = await state(); s.votesUsed < game.rules.voteCount; s = await state()) {
      const secret = await hiddenSecret();
      await choose(`st-vote-suspect-${secret.suspectId}`);
      await choose(`st-vote-probe-${secret.id}`);
      await activate('st-vote-submit', 'Space');
      await checkFocus('투표 확인 열기');
      await activate('st-vote-confirm');
      await until((n) => n.votesUsed > s.votesUsed, '투표');
      await checkFocus('투표한 뒤');
    }
  }
  if (types.includes('requests') && !requested) {
    const secret = await hiddenSecret();
    await activate(`st-request-${secret.id}`);
    await checkFocus('의뢰 확인 열기');
    await activate('st-request-confirm');
    await until((s) => s.requestsUsed === 1, '의뢰');
    await checkFocus('의뢰한 뒤');
    requested = true;
  }

  if (index === game.stages.length - 1) return;
  const before = await said();
  await activate('st-advance');
  if (await exists('st-advance-confirm')) {
    await checkDialog('st-advance');
    await activate('st-advance-confirm');
  }
  await until((s) => s.stageIndex === index + 1, '다음 단계');
  await settle();
  await checkFocus('다음 단계');
  await expectSaid(before, '새 단계');
}

/** 지금 지적할 수 있는 모순 하나 */
function findContradiction(flags) {
  for (const c of game.contradictions) {
    const statement = game.suspects.find((s) => s.id === c.suspectId).statements.find((s) => s.id === c.statementId);
    if (!meets(flags, c) || !meets(flags, statement)) continue;
    if (statement.retractedBy && flags.includes(statement.retractedBy)) continue;
    for (const a of c.accepts) {
      const e = game.evidence.find((x) => x.id === a.evidenceId);
      if (!meets(flags, e) || (a.itemId && !meets(flags, e.items.find((i) => i.id === a.itemId)))) continue;
      return { ...c, evidenceId: e.id, itemId: a.itemId ?? e.items?.find((i) => meets(flags, i))?.id };
    }
  }
}

async function interrogate() {
  await go('interrogation');
  const { flags } = await state();
  const suspect = game.suspects.find((s) => s.questions.some((q) => meets(flags, q)));
  const question = suspect.questions.find((q) => meets(flags, q));
  await activate(`ig-suspect-${suspect.id}`);
  await activate(`ig-question-${question.id}`);
  await until((s) => s.flags.includes(`asked:${question.id}`), '질문');
  await checkFocus('질문한 뒤');
  // 물었던 질문을 다시 누르면 지난 답으로 간다.
  await activate(`ig-question-${question.id}`);
  await checkFocus('지난 답으로');

  const hit = findContradiction((await state()).flags);
  if (!hit) throw new Error('지적할 수 있는 모순이 없다');
  await activate(`ig-suspect-${hit.suspectId}`);
  const opener = `ig-confront-${hit.statementId}`;
  await activate(opener);
  await checkDialog(opener);
  await activate(`ig-evidence-${hit.evidenceId}`);
  await checkFocus('증거 고른 뒤');
  await activate('ig-back');
  await checkFocus('다시 고르기');
  await activate(`ig-evidence-${hit.evidenceId}`);
  if (hit.itemId) await choose(`ig-item-${hit.itemId}`);
  const before = await said();
  const count = (await state()).log.length;
  await activate('ig-present');
  await until((s) => s.log.length > count, '증거 제시');
  await checkFocus('증거 제시 뒤');
  await expectSaid(before, '모순 지적 결과');
  expect((await state()).log.at(-1).kind === 'contradiction', '모순 지적이 성공하지 않았다');
  await audit('모순 지적 결과');
  await activate('ig-done');
  await checkFocus('결과 창 닫은 뒤');
}

async function boardAndFinal() {
  await go('board');
  const card = `bd-evidence-${(await page.locator('[data-testid^="bd-evidence-"]').first().getAttribute('data-testid')).slice(12)}`;
  await activate(card);
  await checkDialog(card);
  await press('Escape', '보드 증거 상세 닫기');
  // 인물 카드는 심문 화면으로 바로 넘어간다.
  await activate(`bd-suspect-${game.suspects[0].id}`);
  await until((s) => s.screen === 'interrogation', '인물 카드');
  await expectFocusOnScreen('인물 카드로');

  await go('final');
  const { solution } = game.accusation;
  for (const axis of ['culprit', 'motive', 'method']) await choose(`fn-${axis}-${solution[axis]}`);
  await activate('fn-submit');
  await checkDialog('fn-submit');
  const before = await said();
  await activate('fn-confirm');
  await until((s) => s.outcome === 'solved', '지목');
  await settle();
  await checkFocus('지목한 뒤');
  await expectSaid(before, '결말');
  await audit('결말');
  await activate('fn-restart');
  await checkDialog('fn-restart');
  await activate('fn-restart-confirm');
  await until((s) => s.outcome === null, '처음부터');
  await settle();
  await checkFocus('처음부터 다시');
}

try {
  await page.goto(BASE_URL);
  await page.getByTestId('shell-start').waitFor();
  await audit('시작 화면');
  await activate('shell-start');
  await page.getByTestId('sh-nav-story').waitFor();
  await expectFocusOnScreen('게임 시작');
  await checkFocus('게임 시작');
  for (let i = 0; i < game.stages.length; i++) await playStage(i);
  expect(openedEvidence, '증거 상세를 열어 보지 못했다');
  expect(hinted, '힌트를 쓰지 못했다');
  expect(requested, '의뢰를 하지 못했다');
  await interrogate();
  await boardAndFinal();
  const scrolls = await page.evaluate(() => window.__scrolls);
  expect(!scrolls.includes('smooth'), '움직임 줄이기인데 자동 스크롤이 부드럽게 움직인다');
  log(`자동 스크롤 ${scrolls.length}회 확인`);
  // 다시 열면 이어하기가 나온다. 확인 창을 거쳐 이어 간다.
  await page.reload();
  await page.getByTestId('shell-continue').waitFor();
  await activate('shell-restart');
  await checkDialog('shell-restart');
  await press('Escape', '시작 화면 확인 창 닫기');
  await activate('shell-continue');
  await expectFocusOnScreen('이어하기');
} catch (e) {
  fail(e.message.split('\n').slice(0, 4).join(' / '));
  await page.screenshot({ path: join(OUT, 'keyboard-fail.png'), fullPage: true }).catch(() => {});
}
await browser.close();

log(failures.size ? `실패 ${failures.size}건` : '통과');
writeFileSync(join(OUT, 'keyboard.log'), `${lines.join('\n')}\n`);
process.exit(failures.size ? 1 : 0);
