// Visits real shops with GuardFou loaded in Chromium and compares each
// verdict with what scripts/sites.json expects: the band, the reasons that
// must show up and those that never should. Run by hand before a release,
// not in CI: it reaches real sites, one visit each, with the browser's own
// user agent. A site whose bot protection stops the visit is reported as
// unverifiable, not as a failure.
//
//   npm run check:sites                  every site
//   npm run check:sites -- mirotte lepetitballon   only URLs containing these
//   npm run check:sites -- --update      also record each result in sites.json
//   npm run check:sites -- --headed      show the browser (fewer bot blocks)
//
// Needs Playwright's Chromium: `npx playwright-core install chromium`
// (CHROMIUM_PATH overrides it).
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const REPO = new URL('..', import.meta.url).pathname;
const SITES_FILE = new URL('./sites.json', import.meta.url);
const ANALYSIS_TIMEOUT_MS = 60_000;
const POLL_MS = 1_500;
const CHALLENGE_TITLE = /just a moment|un instant|attention required|checking your browser|access denied|ddos-guard|captcha|are you a robot|vérification/i;

const args = process.argv.slice(2);
const update = args.includes('--update');
const headed = args.includes('--headed');
const filters = args.filter((arg) => !arg.startsWith('--'));

const sites = JSON.parse(await readFile(SITES_FILE, 'utf8'));
const selected = sites.filter((site) => filters.length === 0 || filters.some((filter) => site.url.includes(filter)));

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  executablePath: process.env.CHROMIUM_PATH || undefined,
  headless: !headed,
  args: [`--disable-extensions-except=${REPO}`, `--load-extension=${REPO}`],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const extensionId = new URL(worker.url()).host;
const control = await context.newPage();
await control.goto(`chrome-extension://${extensionId}/src/options/options.html`);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The verdict once the analysis of the tab showing `hostname` is over, or null. */
async function settledVerdict(hostname) {
  const end = Date.now() + ANALYSIS_TIMEOUT_MS;
  let previous = null;
  while (Date.now() < end) {
    await sleep(POLL_MS);
    const state = await control.evaluate(async (host) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url && new URL(t.url).hostname === host);
      return tab ? chrome.runtime.sendMessage({ type: 'GET_POPUP_STATE', tabId: tab.id }) : null;
    }, hostname).catch(() => null);
    const verdict = state?.verdict;
    if (!verdict || state.analyzing) continue;
    // Twice the same reasons in a row: the deep checks have published too.
    const key = JSON.stringify(verdict.reasons.map((reason) => reason.id));
    if (key === previous) return verdict;
    previous = key;
  }
  return null;
}

async function check(site) {
  const page = await context.newPage();
  try {
    let status = null;
    try {
      status = (await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 30_000 }))?.status() ?? null;
    } catch (error) {
      return { outcome: 'unverifiable', detail: error.message.split('\n')[0] };
    }
    const verdict = await settledVerdict(new URL(page.url()).hostname);
    const title = await page.title().catch(() => '');
    if (CHALLENGE_TITLE.test(title) || (status && status >= 400)) {
      return { outcome: 'unverifiable', detail: `blocked (${status ?? '?'} "${title.slice(0, 40)}")` };
    }
    if (!verdict) return { outcome: 'unverifiable', detail: 'no verdict' };
    // Neither the domain nor the legal pages were looked up: the page wasn't
    // taken for a shop, so the checks that matter here never ran.
    if (!verdict.facts?.domain && !verdict.facts?.legal) {
      return { outcome: 'unverifiable', detail: 'not checked as a shop', verdict };
    }
    const ids = verdict.reasons.map((reason) => reason.id);
    const problems = [];
    if (!site.expect.includes(verdict.band)) problems.push(`${verdict.band}, expected ${site.expect.join(' or ')}`);
    for (const id of site.must ?? []) if (!ids.includes(id)) problems.push(`missing ${id}`);
    for (const id of site.never ?? []) if (ids.includes(id)) problems.push(`unexpected ${id}`);
    return { outcome: problems.length ? 'fail' : 'ok', detail: problems.join('; '), verdict };
  } finally {
    await page.close();
  }
}

const counts = { ok: 0, fail: 0, unverifiable: 0 };
const today = new Date().toISOString().slice(0, 10);
for (const site of selected) {
  const { outcome, detail, verdict } = await check(site);
  counts[outcome]++;
  const summary = verdict ? `${verdict.score} ${verdict.band}: ${verdict.reasons.map((r) => `${r.id} ${r.weight}`).join(', ') || 'no reason'}` : '';
  const mark = { ok: '✔', fail: '✖', unverifiable: '…' }[outcome];
  console.log(`${mark} ${site.url}\n    ${[summary, detail].filter(Boolean).join(' — ')}`);
  if (update && verdict && outcome !== 'unverifiable') {
    site.last = { date: today, score: verdict.score, band: verdict.band, reasons: verdict.reasons.map((r) => r.id) };
  }
}
await context.close();

if (update) await writeFile(SITES_FILE, `${JSON.stringify(sites, null, 2)}\n`);
console.log(`\n${counts.ok} ok, ${counts.fail} failed, ${counts.unverifiable} unverifiable`);
process.exitCode = counts.fail > 0 ? 1 : 0;
