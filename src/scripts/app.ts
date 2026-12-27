import { formatParamValue } from '../lib/abi.ts';
import { buildJsonDigest, buildMarkdownDigest } from '../lib/digest.ts';
import { checkGuardrail, VERIFIED_GUARDRAILS } from '../lib/guardrails.ts';
import { STRINGS } from '../lib/i18n.ts';
import type { ContractSpec, ParameterSpec } from '../lib/pdao-registry.ts';
import { fetchLivePdaoBrowser } from '../lib/rpc.ts';
import type { RpipRecord, RpipSnapshot } from '../lib/rpip-parser.ts';
import {
  diffPdaoValues,
  readUrlState,
  writeUrlState,
  type ActiveTab,
  type AppFilterState,
  type ParamDiffEntry,
  type PdaoSnapshot,
} from '../lib/url-state.ts';

interface BootPayload {
  pdao: PdaoSnapshot;
  rpips: RpipSnapshot;
  contracts: ContractSpec[];
  params: ParameterSpec[];
}

const bootEl = document.getElementById('boot-data');
if (!bootEl?.textContent) {
  throw new Error('Missing boot-data payload');
}
const boot = JSON.parse(bootEl.textContent) as BootPayload;

const baselinePdao: PdaoSnapshot = boot.pdao;
let currentPdao: PdaoSnapshot = boot.pdao;
let currentMode: 'live' | 'snapshot' = 'snapshot';
let currentDiffs: ParamDiffEntry[] = [];
let state: AppFilterState = readUrlState(window.location.search);

const paramMetaMap = new Map(
  boot.params.map((p) => [p.id, { settingPath: p.settingPath, contract: p.contract, unit: p.unit }]),
);
const rpipByNum = new Map<number, RpipRecord>(boot.rpips.rpips.map((r) => [r.number, r]));

// DOM handles
const refreshBtn = document.getElementById('refresh-rpc-btn') as HTMLButtonElement;
const exportMdBtn = document.getElementById('export-md-btn') as HTMLButtonElement;
const exportJsonBtn = document.getElementById('export-json-btn') as HTMLButtonElement;
const langBtn = document.getElementById('lang-toggle') as HTMLButtonElement;
const themeBtn = document.getElementById('theme-toggle') as HTMLButtonElement;
const sourcePill = document.getElementById('source-pill') as HTMLElement;
const rpcHostEl = document.getElementById('rpc-host') as HTMLElement;
const metaBlockEl = document.getElementById('meta-block') as HTMLAnchorElement;
const metaTimeEl = document.getElementById('meta-time') as HTMLElement;
const kpiOutsideEl = document.getElementById('kpi-outside') as HTMLElement;
const kpiDiffsEl = document.getElementById('kpi-diffs') as HTMLElement;
const diffBanner = document.getElementById('diff-banner') as HTMLElement;

const searchInput = document.getElementById('filter-search') as HTMLInputElement;
const nsSelect = document.getElementById('filter-ns') as HTMLSelectElement;
const statusSelect = document.getElementById('filter-status') as HTMLSelectElement;
const tagSelect = document.getElementById('filter-tag') as HTMLSelectElement;
const scCheckbox = document.getElementById('filter-sc') as HTMLInputElement;
const rawCheckbox = document.getElementById('toggle-raw') as HTMLInputElement;
const scWrap = document.getElementById('sc-filter-wrap') as HTMLElement;
const rawWrap = document.getElementById('raw-toggle-wrap') as HTMLElement;

const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab-btn'));
const panels: Record<ActiveTab, HTMLElement> = {
  pdao: document.getElementById('panel-pdao') as HTMLElement,
  rpips: document.getElementById('panel-rpips') as HTMLElement,
  timeline: document.getElementById('panel-timeline') as HTMLElement,
};

const drawerBackdrop = document.getElementById('detail-backdrop') as HTMLElement;
const drawerCloseBtn = document.getElementById('drawer-close') as HTMLButtonElement;
const toastEl = document.getElementById('toast') as HTMLElement;

let toastTimer: number | undefined;
function showToast(message: string): void {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2400);
}

function t(key: string): string {
  return STRINGS[state.lang][key] ?? STRINGS.en[key] ?? key;
}

function syncUrl(): void {
  const qs = writeUrlState(state);
  const next = `${window.location.pathname}${qs}`;
  window.history.replaceState(null, '', next);
}

function applyLanguage(): void {
  document.documentElement.lang = state.lang;
  langBtn.textContent = state.lang === 'en' ? 'VI' : 'EN';
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (!key) return;
    if (el.classList.contains('tab-btn')) {
      const tab = el.dataset.tab as ActiveTab;
      if (tab === 'pdao') el.textContent = `${t(key)} (${boot.params.length})`;
      if (tab === 'rpips') el.textContent = `${t(key)} (${boot.rpips.totalCount})`;
      if (tab === 'timeline') el.textContent = `${t(key)} (${boot.rpips.transitions.length + boot.rpips.openPrs.length})`;
      return;
    }
    el.textContent = t(key);
  });
  searchInput.placeholder = t('searchPlaceholder');

  // Localize contract option labels & parameter titles
  for (const spec of boot.contracts) {
    const opt = nsSelect.querySelector<HTMLOptionElement>(`option[value="${spec.key}"]`);
    if (opt) opt.textContent = state.lang === 'vi' ? spec.labelVi : spec.labelEn;
  }
  document.querySelectorAll<HTMLElement>('#pdao-tbody tr').forEach((row) => {
    const id = row.dataset.paramId;
    const spec = boot.params.find((p) => p.id === id);
    if (!spec) return;
    const titleEl = row.querySelector<HTMLElement>('.param-title');
    if (titleEl) {
      titleEl.textContent = '';
      titleEl.append(document.createTextNode(state.lang === 'vi' ? spec.labelVi : spec.labelEn));
      if (spec.securityCouncilModifiable) {
        const sc = document.createElement('span');
        sc.className = 'badge badge-sc';
        sc.setAttribute('translate', 'no');
        sc.style.marginLeft = '6px';
        sc.title = t('scTooltip');
        sc.textContent = 'SC*';
        titleEl.append(sc);
      }
    }
    const warnEl = row.querySelector<HTMLElement>('.badge-warn');
    if (warnEl) {
      const rule = VERIFIED_GUARDRAILS[spec.id];
      warnEl.title = state.lang === 'vi' ? rule?.noteVi ?? '' : rule?.noteEn ?? '';
      warnEl.textContent = t('kpiOutside');
    }
  });
  document.querySelectorAll<HTMLElement>('#contracts-grid .contract-card').forEach((card, idx) => {
    const spec = boot.contracts[idx];
    const nameEl = card.querySelector<HTMLElement>('.contract-name');
    if (spec && nameEl) nameEl.textContent = state.lang === 'vi' ? spec.labelVi : spec.labelEn;
  });
  renderDiffBanner();
  updateStatusPill(currentMode);
}

function updateStatusPill(mode: 'live' | 'snapshot' | 'error'): void {
  sourcePill.classList.remove('is-snapshot', 'is-error');
  if (mode === 'live') {
    sourcePill.textContent = t('sourceLive');
  } else if (mode === 'error') {
    sourcePill.classList.add('is-error');
    sourcePill.textContent = t('sourceError');
  } else {
    sourcePill.classList.add('is-snapshot');
    sourcePill.textContent = t('sourceSnapshot');
  }
}

function renderDiffBanner(): void {
  diffBanner.textContent = '';
  if (currentDiffs.length === 0) {
    diffBanner.className = 'banner ok';
    diffBanner.textContent = t('noDiffNote');
    return;
  }
  diffBanner.className = 'banner';
  const title = document.createElement('strong');
  title.textContent = `${t('diffBannerTitle')} (${currentDiffs.length}):`;
  const ul = document.createElement('ul');
  ul.className = 'banner-list';
  for (const d of currentDiffs) {
    const spec = boot.params.find((p) => p.id === d.id);
    const unit = spec?.unit ?? 'count';
    const li = document.createElement('li');
    li.textContent = `${d.settingPath}: ${formatParamValue(d.previousRaw, unit)} -> ${formatParamValue(d.currentRaw, unit)}`;
    ul.append(li);
  }
  diffBanner.append(title, ul);
}

function renderPdaoData(): void {
  const diffIds = new Set(currentDiffs.map((d) => d.id));
  let outsideCount = 0;

  rpcHostEl.textContent = new URL(currentPdao.rpcUrl).hostname;
  metaBlockEl.textContent = `#${currentPdao.blockNumber.toLocaleString('en-US')}`;
  metaBlockEl.href = `https://etherscan.io/block/${currentPdao.blockNumber}`;
  metaTimeEl.textContent = currentPdao.blockTimestamp.slice(0, 16).replace('T', ' ');
  kpiDiffsEl.textContent = String(currentDiffs.length);

  for (const spec of boot.contracts) {
    const link = document.querySelector<HTMLAnchorElement>(`[data-contract-link="${spec.key}"]`);
    const addr = currentPdao.contracts[spec.key];
    if (link && addr) {
      link.textContent = addr;
      link.href = `https://etherscan.io/address/${addr}`;
    }
  }

  for (const param of boot.params) {
    const entry = currentPdao.values[param.id];
    const row = document.querySelector<HTMLTableRowElement>(`#pdao-tbody tr[data-param-id="${param.id}"]`);
    const valEl = document.querySelector<HTMLElement>(`[data-value-cell="${param.id}"]`);
    const rawEl = document.querySelector<HTMLElement>(`[data-raw-cell="${param.id}"]`);
    if (valEl) {
      valEl.textContent = entry?.error ? `Error: ${entry.error}` : formatParamValue(entry?.raw ?? '', param.unit);
    }
    if (rawEl) {
      rawEl.textContent = entry?.raw ?? '';
    }
    if (row) {
      row.classList.toggle('is-diff', diffIds.has(param.id));
      const existingWarn = row.querySelector<HTMLElement>('.badge-warn');
      if (existingWarn?.parentElement) existingWarn.parentElement.remove();
      if (entry && !entry.error && checkGuardrail(param.id, entry.raw) === 'outside') {
        outsideCount++;
        const td = valEl?.parentElement;
        if (td) {
          const wrap = document.createElement('div');
          wrap.style.marginTop = '4px';
          const badge = document.createElement('span');
          badge.className = 'badge badge-warn';
          const rule = VERIFIED_GUARDRAILS[param.id];
          badge.title = state.lang === 'vi' ? rule?.noteVi ?? '' : rule?.noteEn ?? '';
          badge.textContent = state.lang === 'vi' ? 'Ngoài require()' : 'Outside require()';
          wrap.append(badge);
          td.append(wrap);
        }
      }
    }
  }

  kpiOutsideEl.textContent = String(outsideCount);
  renderDiffBanner();
}

function applyTab(): void {
  tabButtons.forEach((btn) => {
    const active = btn.dataset.tab === state.tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  (Object.keys(panels) as ActiveTab[]).forEach((k) => {
    panels[k].classList.toggle('active', k === state.tab);
  });

  nsSelect.style.display = state.tab === 'pdao' ? '' : 'none';
  scWrap.style.display = state.tab === 'pdao' ? '' : 'none';
  rawWrap.style.display = state.tab === 'pdao' ? '' : 'none';
  statusSelect.style.display = state.tab === 'rpips' ? '' : 'none';
}

function applyFilters(): void {
  const q = state.q.trim().toLowerCase();

  // pDAO rows
  let pdaoShown = 0;
  document.querySelectorAll<HTMLTableRowElement>('#pdao-tbody tr').forEach((row) => {
    const contract = row.dataset.contract || '';
    const tags = (row.dataset.tags || '').split(',').filter(Boolean);
    const isSc = row.dataset.sc === '1';
    const text = row.textContent?.toLowerCase() || '';
    const match =
      (state.ns === 'all' || contract === state.ns) &&
      (state.tag === 'all' || tags.includes(state.tag)) &&
      (!state.scOnly || isSc) &&
      (!q || text.includes(q));
    row.style.display = match ? '' : 'none';
    if (match) pdaoShown++;
  });
  const pdaoEmpty = document.getElementById('pdao-empty') as HTMLElement;
  pdaoEmpty.style.display = pdaoShown === 0 ? '' : 'none';

  // RPIP rows
  let rpipShown = 0;
  document.querySelectorAll<HTMLTableRowElement>('#rpips-tbody tr').forEach((row) => {
    const status = row.dataset.status || '';
    const tags = (row.dataset.tags || '').split(',').filter(Boolean);
    const text = row.textContent?.toLowerCase() || '';
    const match =
      (state.status === 'all' || status === state.status) &&
      (state.tag === 'all' || tags.includes(state.tag)) &&
      (!q || text.includes(q));
    row.style.display = match ? '' : 'none';
    if (match) rpipShown++;
  });
  const rpipEmpty = document.getElementById('rpips-empty') as HTMLElement;
  rpipEmpty.style.display = rpipShown === 0 ? '' : 'none';

  // Timeline items
  document.querySelectorAll<HTMLElement>('#transitions-list .event-item').forEach((card) => {
    const rpipNum = Number(card.dataset.trRpip || 0);
    const rec = rpipByNum.get(rpipNum);
    const tags = rec?.tags ?? [];
    const text = card.textContent?.toLowerCase() || '';
    const match =
      (state.tag === 'all' || tags.includes(state.tag as never)) &&
      (!q || text.includes(q));
    card.style.display = match ? '' : 'none';
  });

  document.querySelectorAll<HTMLElement>('#prs-list .event-item').forEach((card) => {
    const tags = (card.dataset.prTags || '').split(',').filter(Boolean);
    const text = card.textContent?.toLowerCase() || '';
    const match = (state.tag === 'all' || tags.includes(state.tag)) && (!q || text.includes(q));
    card.style.display = match ? '' : 'none';
  });
}

function openRpipDrawer(rpipNum: number): void {
  const rec = rpipByNum.get(rpipNum);
  if (!rec) return;

  (document.getElementById('drawer-eyebrow') as HTMLElement).textContent = `RPIP-${rec.number} · ${rec.type}${rec.category ? ` (${rec.category})` : ''}`;
  (document.getElementById('drawer-title') as HTMLElement).textContent = rec.title;
  (document.getElementById('drawer-abstract') as HTMLElement).textContent = rec.abstract || rec.description || '—';
  (document.getElementById('drawer-authors') as HTMLElement).textContent = rec.author;

  const badges = document.getElementById('drawer-badges') as HTMLElement;
  badges.textContent = '';
  const statusBadge = document.createElement('span');
  const stLower = rec.status.toLowerCase();
  statusBadge.className = `badge ${stLower === 'final' ? 'badge-final' : stLower === 'living' || stLower === 'review' ? 'badge-living' : stLower === 'draft' ? 'badge-draft' : 'badge-stagnant'}`;
  statusBadge.textContent = rec.status;
  badges.append(statusBadge);
  for (const tag of rec.tags) {
    const b = document.createElement('span');
    b.className = 'badge badge-tag';
    b.textContent = tag;
    badges.append(b);
  }

  const reqWrap = document.getElementById('drawer-requires-wrap') as HTMLElement;
  const reqEl = document.getElementById('drawer-requires') as HTMLElement;
  if (rec.requires.length > 0) {
    reqWrap.style.display = '';
    reqEl.textContent = rec.requires.join(', ');
  } else {
    reqWrap.style.display = 'none';
  }

  const links = document.getElementById('drawer-links') as HTMLElement;
  links.textContent = '';
  const makeLink = (label: string, href: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noreferrer';
    a.className = 'btn';
    a.textContent = label;
    return a;
  };
  links.append(makeLink(t('detailOpenRpip'), rec.url));
  links.append(makeLink(t('detailGithub'), rec.githubUrl));
  if (rec.discussionsTo) links.append(makeLink(t('detailForum'), rec.discussionsTo));
  if (rec.voteTo) links.append(makeLink(t('detailVote'), rec.voteTo));

  drawerBackdrop.classList.add('open');
}

function closeDrawer(): void {
  drawerBackdrop.classList.remove('open');
}

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`${t('copyDigestOk')}: ${filename}`);
}

async function runLiveRpcRefresh(): Promise<void> {
  refreshBtn.disabled = true;
  refreshBtn.textContent = t('refreshing');
  try {
    const live = await fetchLivePdaoBrowser();
    currentPdao = live;
    currentMode = 'live';
    currentDiffs = diffPdaoValues(baselinePdao.values, live.values, paramMetaMap);
    renderPdaoData();
    updateStatusPill('live');
    applyFilters();
  } catch {
    updateStatusPill('error');
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = t('refreshBtn');
  }
}

// Wire initial UI state from URL
searchInput.value = state.q;
nsSelect.value = state.ns;
statusSelect.value = state.status;
tagSelect.value = state.tag;
scCheckbox.checked = state.scOnly;
applyLanguage();
applyTab();
applyFilters();

// Event listeners
tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab as ActiveTab;
    applyTab();
    applyFilters();
    syncUrl();
  });
});

searchInput.addEventListener('input', () => {
  state.q = searchInput.value;
  applyFilters();
  syncUrl();
});

nsSelect.addEventListener('change', () => {
  state.ns = nsSelect.value;
  applyFilters();
  syncUrl();
});

statusSelect.addEventListener('change', () => {
  state.status = statusSelect.value;
  applyFilters();
  syncUrl();
});

tagSelect.addEventListener('change', () => {
  state.tag = tagSelect.value;
  applyFilters();
  syncUrl();
});

scCheckbox.addEventListener('change', () => {
  state.scOnly = scCheckbox.checked;
  applyFilters();
  syncUrl();
});

rawCheckbox.addEventListener('change', () => {
  document.body.classList.toggle('show-raw', rawCheckbox.checked);
});

langBtn.addEventListener('click', () => {
  state.lang = state.lang === 'en' ? 'vi' : 'en';
  applyLanguage();
  syncUrl();
});

themeBtn.addEventListener('click', () => {
  const isDark = document.documentElement.classList.toggle('dark');
  try {
    localStorage.setItem('rp-rpip-theme', isDark ? 'dark' : 'light');
  } catch {
    // ignore storage restriction
  }
});

refreshBtn.addEventListener('click', () => {
  void runLiveRpcRefresh();
});

exportMdBtn.addEventListener('click', () => {
  const md = buildMarkdownDigest(currentPdao, boot.rpips, currentDiffs, currentMode);
  const stamp = new Date().toISOString().slice(0, 10);
  downloadFile(`rocketpool-governance-digest-${stamp}.md`, md, 'text/markdown;charset=utf-8');
});

exportJsonBtn.addEventListener('click', () => {
  const json = buildJsonDigest(currentPdao, boot.rpips, currentDiffs, currentMode);
  const stamp = new Date().toISOString().slice(0, 10);
  downloadFile(`rocketpool-governance-digest-${stamp}.json`, json, 'application/json;charset=utf-8');
});

document.querySelectorAll<HTMLTableRowElement>('#rpips-tbody tr[data-rpip-num]').forEach((row) => {
  row.addEventListener('click', () => {
    const num = Number(row.dataset.rpipNum);
    if (Number.isFinite(num)) openRpipDrawer(num);
  });
});

drawerCloseBtn.addEventListener('click', closeDrawer);
drawerBackdrop.addEventListener('click', (e) => {
  if (e.target === drawerBackdrop) closeDrawer();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeDrawer();
  } else if (e.key === '/' && document.activeElement !== searchInput && !drawerBackdrop.classList.contains('open')) {
    e.preventDefault();
    searchInput.focus();
  }
});

// Automatically fetch live Ethereum mainnet RPC state on page load, falling back gracefully to snapshot
void runLiveRpcRefresh();
