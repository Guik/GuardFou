import { t, uiLanguage } from '../shared/i18n.js';
import { formatList } from '../core/i18n.js';
import { timelineEvents, relativeTime, employeeRange, titleCaseCountry, LABELLED_LEGAL_FORMS } from '../core/summary.js';
import { MAX_LISTED_NEIGHBORS } from '../core/hosting.js';
import { reviewSiteLinks } from '../core/reviews.js';

const BAND_LABELS = { green: t('bandGreen'), orange: t('bandOrange'), red: t('bandRed') };
const DATE_FORMAT = new Intl.DateTimeFormat(uiLanguage(), { year: 'numeric', month: 'long', day: 'numeric' });
const RELATIVE_FORMAT = new Intl.RelativeTimeFormat(uiLanguage(), { numeric: 'auto' });
const RING_RADIUS = 52;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

let currentTabId = null;

// How long the popup waits for an analysis still running before giving up
// and saying there's none. Lookups are cached and time out on their own
// well before this.
const ANALYSIS_WAIT_MS = 20_000;
// After ANALYSIS_WAIT_MS the popup says the analysis is slow, but keeps
// waiting up to this long and shows the result if it comes.
const ANALYSIS_MAX_WAIT_MS = 60_000;
const ANALYSIS_POLL_MS = 400;

/**
 * The tab's verdict, waiting for it while the background is still analyzing
 * the page, the page is still loading, or the background hasn't answered.
 * @returns {Promise<{ verdict?: object, slow?: boolean }>} slow when the
 *   analysis was still running (or unanswered) at the deadline; neither
 *   when there's no analysis to wait for
 */
async function waitForVerdict(tabId, { onSlow } = {}) {
  const slowAt = Date.now() + ANALYSIS_WAIT_MS;
  const deadline = Date.now() + ANALYSIS_MAX_WAIT_MS;
  let saidSlow = false;
  for (;;) {
    // Each question is bounded too: a background script that doesn't answer
    // must not keep the popup on "Analyzing…" past the deadline.
    const remaining = Math.max(deadline - Date.now(), 0);
    const [state, tab] = await Promise.all([
      orNullAfter(browser.runtime.sendMessage({ type: 'GET_POPUP_STATE', tabId }), Math.min(remaining, 5000)),
      browser.tabs.get(tabId).catch(() => null),
    ]);
    if (state?.verdict) return { verdict: state.verdict };
    // No answer at all (state null) means the background is busy: keep waiting.
    const stillWorking = state === null || state.analyzing || tab?.status === 'loading';
    if (!stillWorking) return {};
    if (Date.now() >= deadline) return { slow: true };
    if (!saidSlow && Date.now() >= slowAt) {
      saidSlow = true;
      onSlow?.();
    }
    await new Promise((resolve) => setTimeout(resolve, ANALYSIS_POLL_MS));
  }
}

function orNullAfter(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([promise.catch(() => null), timeout]).finally(() => clearTimeout(timer));
}

/**
 * The tab to show: the active one, or, when the banner's "Details" button
 * opened this page in a window of its own, the tab named in its address.
 */
async function analyzedTab() {
  const tabParam = new URLSearchParams(location.search).get('tabId');
  if (tabParam !== null) {
    document.documentElement.classList.add('standalone');
    return browser.tabs.get(Number(tabParam)).catch(() => null);
  }
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

async function main() {
  const hasAccess = await browser.permissions.contains({ origins: ['<all_urls>'] });
  if (!hasAccess) {
    show('activate');
    document.getElementById('activate-btn').addEventListener('click', async () => {
      const granted = await browser.permissions.request({ origins: ['<all_urls>'] });
      if (granted) window.location.reload();
    });
    return;
  }

  const tab = await analyzedTab();
  if (!tab) {
    show('empty');
    return;
  }
  currentTabId = tab.id;
  document.getElementById('identity-toggle').hidden = false;

  const { verdict, slow } = await waitForVerdict(tab.id, { onSlow: () => show('slow') });
  if (!verdict) {
    show(slow ? 'slow' : 'empty');
    return;
  }

  show('result');
  renderScore(verdict);
}

function renderScore(verdict) {
  const ring = document.getElementById('score-ring');
  ring.className = `score-ring ${verdict.band}`;

  const progress = document.getElementById('ring-progress');
  progress.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
  progress.style.strokeDashoffset = `${RING_CIRCUMFERENCE}`;
  // Set to full offset first, then animate to the real value on the next
  // frame so the ring fills in on open instead of appearing already full.
  requestAnimationFrame(() => {
    progress.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - verdict.score / 100)}`;
  });

  document.getElementById('score-number').textContent = verdict.score;
  const bandLabel = document.getElementById('band-label');
  bandLabel.textContent = BAND_LABELS[verdict.band];
  bandLabel.className = `band-label ${verdict.band}`;
  document.getElementById('domain').textContent = verdict.domain;
  renderSummary(verdict.facts);
  renderDropshipping(verdict.dropshipping);

  const list = document.getElementById('reasons');
  list.innerHTML = '';
  if (verdict.reasons.length === 0) {
    const li = document.createElement('li');
    li.textContent = t('popupNoReasons');
    list.appendChild(li);
  } else {
    for (const reason of verdict.reasons) {
      const li = document.createElement('li');
      li.textContent = reason.message;
      li.className = reason.weight > 0 ? 'weight-positive' : reason.weight < 0 ? 'weight-negative' : '';
      list.appendChild(li);
    }
  }
  renderReviewLinks(verdict.domain);
}

/** Links to the sites where buyers report scams, for the domain shown. */
function renderReviewLinks(domain) {
  const links = reviewSiteLinks(domain);
  const list = document.getElementById('reviews-links');
  list.replaceChildren();
  for (const { name, url } of links) {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.href = url;
    link.textContent = name;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    li.appendChild(link);
    list.appendChild(li);
  }
  document.getElementById('reviews').hidden = links.length === 0;
}

/** @param {Array<{id: string, message: string}> | undefined} clues */
function renderDropshipping(clues) {
  const section = document.getElementById('dropshipping');
  section.hidden = !clues?.length;
  const list = document.getElementById('dropshipping-clues');
  list.innerHTML = '';
  for (const clue of clues ?? []) {
    const li = document.createElement('li');
    li.textContent = clue.message;
    list.appendChild(li);
  }
}

/** "6 years ago", "in 3 months", or null for a missing or unreadable date. */
function relative(isoString) {
  const date = isoString ? new Date(isoString) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const { value, unit } = relativeTime(date);
  return RELATIVE_FORMAT.format(value, unit);
}

function companyCountry(country) {
  return country ? titleCaseCountry(country) : t('summaryFrance');
}

/**
 * The site at a glance, under the score: domain, company, legal notice. A
 * line is left out when its lookup didn't run (a page that isn't a shop),
 * and the identity card runs them all.
 * @param {ReturnType<typeof import('../core/summary.js').buildSiteFacts> | undefined} facts
 */
function renderSummary(facts) {
  const rows = [];
  const domain = facts?.domain;
  if (domain) {
    const created = relative(domain.registeredAt);
    const expires = relative(domain.expiresAt);
    const expired = domain.expiresAt && new Date(domain.expiresAt) < new Date();
    const parts = [
      created && t('summaryDomain', created),
      expires && t(expired ? 'summaryExpired' : 'summaryExpires', expires),
    ];
    rows.push({ icon: '🌐', text: parts.filter(Boolean).join(' · '), tone: expired ? 'warning' : '' });
  }

  const company = facts?.company;
  if (company) {
    if (!company.hasNumber) {
      rows.push({ icon: '🏢', text: t('summaryNoCompanyNumber'), tone: 'muted' });
    } else if (company.checksumValid === false) {
      rows.push({ icon: '🏢', text: t('summaryCompanyInvalid'), tone: 'warning' });
    } else if (company.found === false) {
      rows.push({ icon: '🏢', text: t('summaryCompanyNotFound'), tone: 'warning' });
    } else if (company.found) {
      const created = relative(company.creationDate);
      const closed = company.status === 'C';
      const parts = [company.name, companyCountry(company.country), created && t('summaryCompanyCreated', created), closed && t('summaryCompanyClosed')];
      rows.push({ icon: '🏢', text: parts.filter(Boolean).join(' · '), tone: closed ? 'warning' : '' });
    }
  }

  const legal = facts?.legal;
  if (legal) {
    if (legal.unreadable) {
      rows.push({ icon: '📄', text: t('summaryLegalUnreadable'), tone: 'muted' });
    } else if (!legal.found) {
      rows.push({ icon: '📄', text: t('summaryLegalNone'), tone: 'warning' });
    } else {
      // One short sentence per case, so the row fits on one line.
      const text = legal.missing === null ? t('summaryLegalFound')
        : legal.missing === 0 ? t('summaryLegalComplete')
          : legal.missing === 1 ? t('summaryLegalMissingOne') : t('summaryLegalMissingOther', legal.missing);
      rows.push({ icon: '📄', text, tone: '' });
    }
  }

  const list = document.getElementById('summary');
  list.innerHTML = '';
  if (rows.length === 0) rows.push({ icon: '', text: t('summaryMore'), tone: 'muted' });
  for (const row of rows) {
    const li = document.createElement('li');
    li.className = row.tone;
    const icon = document.createElement('span');
    icon.className = 'summary-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = row.icon;
    li.append(icon, document.createTextNode(row.text));
    list.appendChild(li);
  }
}

function show(sectionId) {
  for (const id of ['loading', 'activate', 'result', 'empty', 'slow']) {
    document.getElementById(id).hidden = id !== sectionId;
  }
}

function formatDate(isoString) {
  if (!isoString) return t('cardUnknownDate');
  const date = new Date(isoString);
  return Number.isNaN(date.getTime()) ? t('cardUnknownDate') : DATE_FORMAT.format(date);
}

function formatSiret(candidate) {
  const d = candidate.digits;
  return candidate.type === 'siret' ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}` : `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
}

// The ✓/! marker is part of the actual text (not a CSS ::before symbol), so
// it's included when the user copies/selects the list — CSS-generated
// content is invisible to copy/paste and to some screen readers.
function addChecklistItem(ul, label, ok) {
  const li = document.createElement('li');
  li.className = 'checklist-item';
  const marker = document.createElement('span');
  marker.className = ok ? 'seo-ok' : 'seo-fail';
  marker.textContent = ok ? '✓' : '!';
  li.append(marker, document.createTextNode(` ${label}`));
  ul.appendChild(li);
}

function addField(dl, term, buildDescription) {
  const dt = document.createElement('dt');
  dt.textContent = term;
  const dd = document.createElement('dd');
  buildDescription(dd);
  dl.append(dt, dd);
}

/**
 * What the French registry says about the company: legal form, activity,
 * size, head office, people. Records cached before these fields were kept
 * only have the name and status, so each line is optional.
 */
function addCompanyDetails(ul, registry) {
  const add = (text, className = '') => {
    if (!text) return;
    const li = document.createElement('li');
    li.textContent = text;
    li.className = className;
    ul.appendChild(li);
  };
  if (registry.legalFormCode) {
    const form = LABELLED_LEGAL_FORMS.includes(registry.legalFormCode)
      ? t(`legalForm_${registry.legalFormCode}`)
      : t('companyLegalFormCode', registry.legalFormCode);
    add(t('companyLegalForm', form));
  }
  if (registry.nafSection && registry.nafCode) add(t('companyActivity', t(`nafSection_${registry.nafSection}`), registry.nafCode));
  if (registry.creationDate) add(t('companyFounded', `${formatDate(registry.creationDate)} (${relative(registry.creationDate)})`));
  if (registry.closureDate) add(t('companyClosedOn', formatDate(registry.closureDate)), 'warning');
  const employees = employeeRange(registry.employeesCode);
  if (employees) add(t('companyEmployees', employees));
  if (registry.address) {
    // The registry's address of a head office abroad usually ends with the country already.
    const withCountry = registry.country && !registry.address.toUpperCase().includes(registry.country);
    add(t('companyHeadOffice', withCountry ? `${registry.address} (${titleCaseCountry(registry.country)})` : registry.address));
  }
  if (registry.tradeNames?.length) add(t('companyTradeNames', formatList(registry.tradeNames)));
  if (registry.directors?.length) {
    add(t('companyDirectors', formatList(registry.directors.map((d) => (d.role ? `${d.name} (${d.role})` : d.name)))));
  }
  if (registry.siren) {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.href = `https://annuaire-entreprises.data.gouv.fr/entreprise/${encodeURIComponent(registry.siren)}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = t('companyRegistryLink');
    li.appendChild(link);
    ul.appendChild(li);
  }
}

/**
 * Who owns the site's IP address and which other sites share it. Shown,
 * not scored: see core/hosting.js.
 */
function renderHosting(dd, hosting) {
  if (!hosting) {
    dd.textContent = t('hostingUnknown');
    dd.className = 'muted';
    return;
  }
  const ul = document.createElement('ul');
  const add = (text, className = '') => {
    const li = document.createElement('li');
    li.textContent = text;
    li.className = className;
    ul.appendChild(li);
  };
  const owner = hosting.owner ?? hosting.platform;
  if (owner) add(t('hostingOwner', hosting.country ? `${owner} (${hosting.country})` : owner));
  add(t('hostingIp', hosting.ip));
  if (hosting.platform === 'Cloudflare') {
    add(t('hostingCloudflare'), 'muted');
  } else if (hosting.platform) {
    add(t('hostingPlatform', hosting.platform), 'muted');
  } else if (!hosting.neighbors) {
    add(t('hostingNeighborsUnavailable'), 'muted');
  } else if (hosting.neighbors.length === 0) {
    add(t('hostingNoNeighbors'));
  } else if (hosting.neighbors.length > MAX_LISTED_NEIGHBORS) {
    add(t('hostingManyNeighbors', hosting.neighbors.length));
  } else {
    const li = document.createElement('li');
    li.append(...neighborLinks(hosting.neighbors));
    ul.appendChild(li);
  }
  dd.appendChild(ul);
}

/**
 * "Same server as: a.fr and b.fr" with each domain a link to its site. The
 * list is laid out by Intl.ListFormat, so separators follow the language.
 * @param {string[]} domains registrable domains from core/hosting.js
 */
function neighborLinks(domains) {
  const MARKER = '\uE000';
  const [before, after = ''] = t('hostingNeighbors', MARKER).split(MARKER);
  const nodes = [document.createTextNode(before)];
  for (const part of new Intl.ListFormat(uiLanguage(), { type: 'conjunction' }).formatToParts(domains)) {
    if (part.type !== 'element') {
      nodes.push(document.createTextNode(part.value));
      continue;
    }
    const link = document.createElement('a');
    link.href = `https://${part.value}/`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = part.value;
    nodes.push(link);
  }
  nodes.push(document.createTextNode(after));
  return nodes;
}

function renderIdentityCard(card) {
  const dl = document.getElementById('identity-fields');
  dl.innerHTML = '';

  addField(dl, t('cardTimeline'), (dd) => {
    const registry = card.companyCheck?.registry;
    const events = timelineEvents({
      companyCreated: registry?.found ? registry.creationDate : null,
      domainRegistered: card.registrationDate,
      domainChanged: card.lastChangedDate,
      domainExpires: card.expirationDate,
    });
    if (events.length === 0) {
      dd.textContent = t('cardUnknownDate');
      dd.className = 'muted';
      return;
    }
    const ol = document.createElement('ol');
    ol.className = 'timeline';
    for (const event of events) {
      const li = document.createElement('li');
      li.className = event.key === 'today' ? 'today' : event.future ? 'future' : '';
      const label = document.createElement('span');
      label.className = 'timeline-label';
      label.textContent = t(`timeline_${event.key}`);
      li.appendChild(label);
      if (event.key !== 'today') {
        const when = document.createElement('span');
        when.className = 'timeline-date';
        when.textContent = `${DATE_FORMAT.format(event.date)} · ${relative(event.date.toISOString())}`;
        li.appendChild(when);
      }
      ol.appendChild(li);
    }
    dd.appendChild(ol);
  });
  addField(dl, t('cardRegistrar'), (dd) => { dd.textContent = card.registrarName || t('cardUnknownRegistrar'); });

  addField(dl, t('cardHosting'), (dd) => renderHosting(dd, card.hosting));

  addField(dl, t('cardAddress'), (dd) => {
    dd.textContent = card.address || t('cardAddressNotFound');
    if (!card.address) dd.className = 'muted';
  });

  addField(dl, t('cardTechnologies'), (dd) => {
    dd.textContent = card.technologies.length ? card.technologies.join(', ') : t('cardNotDetected');
    if (!card.technologies.length) dd.className = 'muted';
  });

  addField(dl, t('cardSocialLinks'), (dd) => {
    if (card.socialLinks.length === 0) {
      dd.textContent = t('cardNoSocialLinks');
      dd.className = 'muted';
      return;
    }
    const ul = document.createElement('ul');
    for (const link of card.socialLinks) {
      const li = document.createElement('li');
      li.textContent = link.platform;
      ul.appendChild(li);
    }
    dd.appendChild(ul);
  });

  addField(dl, t('cardLegalPages'), (dd) => {
    if (!card.legalUrls || card.legalUrls.length === 0) {
      dd.textContent = t('cardNoLegalLinks');
      dd.className = 'muted';
      return;
    }
    const ul = document.createElement('ul');
    for (const url of card.legalUrls) {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = url;
      link.textContent = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      li.appendChild(link);
      ul.appendChild(li);
    }
    dd.appendChild(ul);
  });

  addField(dl, t('cardLegalText'), (dd) => {
    const legal = card.legalText;
    if (card.legalUnreadable) {
      dd.textContent = t('cardLegalUnreadable');
      dd.className = 'muted';
      return;
    }
    if (!legal.present) {
      dd.textContent = t('cardLegalMissing');
      dd.className = 'warning';
      return;
    }
    const p = document.createElement('p');
    p.style.margin = '0';
    p.textContent = t('cardLegalPresent', legal.detectedLang === 'unknown' ? t('cardLanguageUnknown') : legal.detectedLang);
    dd.appendChild(p);

    const ul = document.createElement('ul');
    if (legal.languageMismatch) {
      const li = document.createElement('li');
      li.textContent = t('cardLanguageMismatch');
      li.className = 'warning';
      ul.appendChild(li);
    }
    if (legal.tooShort) {
      const li = document.createElement('li');
      li.textContent = t('cardLegalTooShort');
      li.className = 'warning';
      ul.appendChild(li);
    }
    if (ul.children.length === 0) {
      const li = document.createElement('li');
      li.textContent = t('cardLegalNothingToReport');
      li.className = 'muted';
      ul.appendChild(li);
    }
    dd.appendChild(ul);
  });

  addField(dl, t('cardMandatoryMentions'), (dd) => {
    const mentions = card.mandatoryMentions;
    if (!mentions) {
      dd.textContent = t('cardMandatoryUnchecked');
      dd.className = 'muted';
      return;
    }
    const ul = document.createElement('ul');
    for (const item of mentions.universal) {
      addChecklistItem(ul, t(`legalField_${item.key}`), item.present);
    }
    const sep = document.createElement('li');
    sep.textContent = t('cardDependsOnStatus');
    sep.className = 'muted';
    sep.style.marginTop = '6px';
    ul.appendChild(sep);
    for (const item of mentions.conditional) {
      addChecklistItem(ul, t(`legalField_${item.key}`), item.present);
    }
    dd.appendChild(ul);
  });

  addField(dl, t('cardCompanyCheck'), (dd) => {
    const check = card.companyCheck;
    if (!check?.candidate) {
      dd.textContent = t('cardNoCompanyNumber');
      dd.className = 'muted';
      return;
    }
    const ul = document.createElement('ul');
    const numberLi = document.createElement('li');
    numberLi.textContent = t('cardCompanyNumberFound', formatSiret(check.candidate));
    ul.appendChild(numberLi);

    if (check.checksumValid === false) {
      const li = document.createElement('li');
      li.textContent = t('cardCompanyNumberInvalid');
      li.className = 'warning';
      ul.appendChild(li);
    } else if (check.registry && !check.registry.found) {
      const li = document.createElement('li');
      li.textContent = t('cardCompanyNotFound');
      li.className = 'warning';
      ul.appendChild(li);
    } else if (check.registry?.found) {
      const statusLi = document.createElement('li');
      statusLi.textContent = t(check.registry.status === 'A' ? 'cardCompanyActive' : 'cardCompanyClosed', check.registry.name);
      statusLi.className = check.registry.status === 'A' ? 'seo-ok' : 'warning';
      ul.appendChild(statusLi);
      addCompanyDetails(ul, check.registry);
    }
    dd.appendChild(ul);
  });

  addField(dl, t('cardSeo'), (dd) => {
    const ul = document.createElement('ul');
    for (const item of card.seoMetaSummary) {
      addChecklistItem(ul, item.label, item.ok);
    }
    dd.appendChild(ul);
  });

  addField(dl, t('cardPopularity'), (dd) => {
    dd.textContent = t('cardNotAvailableYet');
    dd.className = 'muted';
  });

  addField(dl, t('cardBacklinks'), (dd) => {
    dd.textContent = t('cardNotAvailableYet');
    dd.className = 'muted';
  });
}

document.getElementById('identity-btn').addEventListener('click', async () => {
  document.getElementById('identity-toggle').hidden = true;
  const identitySection = document.getElementById('identity');
  identitySection.hidden = false;
  document.getElementById('identity-loading').hidden = false;
  document.getElementById('identity-fields').hidden = true;

  const card = await browser.runtime.sendMessage({ type: 'GET_IDENTITY_CARD', tabId: currentTabId });
  document.getElementById('identity-loading').hidden = true;
  if (!card || card.needsReload) {
    document.getElementById('identity-loading').hidden = false;
    document.getElementById('identity-loading').textContent = t(card?.needsReload ? 'popupIdentityNeedsReload' : 'popupIdentityUnavailable');
    return;
  }
  renderIdentityCard(card);
  document.getElementById('identity-fields').hidden = false;

  // Opening the card can trigger checks the lighter automatic pass skipped
  // (e.g. a page that didn't look like a shop), which may change the real
  // score — refresh the headline view so it never contradicts the details
  // right below it.
  const verdict = await browser.runtime.sendMessage({ type: 'GET_VERDICT', tabId: currentTabId });
  if (verdict) {
    show('result');
    renderScore(verdict);
  }
});

document.getElementById('identity-close-btn').addEventListener('click', () => {
  document.getElementById('identity').hidden = true;
  document.getElementById('identity-toggle').hidden = false;
});

const settingsButton = document.getElementById('options-link');
settingsButton.title = t('popupSettings');
settingsButton.addEventListener('click', () => {
  browser.runtime.openOptionsPage();
});

main().catch(() => show('empty'));
