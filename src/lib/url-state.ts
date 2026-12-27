export type ParamDiffEntry = {
  id: string;
  settingPath: string;
  contract: string;
  unit: string;
  previousRaw: string;
  currentRaw: string;
};

export interface PdaoParameterValue {
  id: string;
  raw: string;
  error?: string;
}

export interface PdaoSnapshot {
  generatedAt: string;
  chainId: number;
  rpcUrl: string;
  blockNumber: number;
  blockTimestamp: string;
  rocketStorage: string;
  contracts: Record<string, string>;
  values: Record<string, PdaoParameterValue>;
}

export interface PdaoHistoryEvent {
  detectedAt: string;
  blockNumber: number;
  id: string;
  settingPath: string;
  contract: string;
  previousRaw: string;
  currentRaw: string;
}

export interface PdaoHistoryFile {
  snapshotsChecked: number;
  lastCheckedBlock: number;
  events: PdaoHistoryEvent[];
}

export function diffPdaoValues(
  baseline: Record<string, PdaoParameterValue>,
  current: Record<string, PdaoParameterValue>,
  meta: Map<string, { settingPath: string; contract: string; unit: string }>,
): ParamDiffEntry[] {
  const diffs: ParamDiffEntry[] = [];
  for (const [id, cur] of Object.entries(current)) {
    const prev = baseline[id];
    if (!prev || cur.error || prev.error) continue;
    if (prev.raw !== cur.raw) {
      const m = meta.get(id);
      diffs.push({
        id,
        settingPath: m?.settingPath ?? id,
        contract: m?.contract ?? 'unknown',
        unit: m?.unit ?? 'count',
        previousRaw: prev.raw,
        currentRaw: cur.raw,
      });
    }
  }
  return diffs;
}

export type ActiveTab = 'rpips' | 'pdao' | 'timeline';

export interface AppFilterState {
  tab: ActiveTab;
  status: string;
  tag: string;
  ns: string;
  q: string;
  scOnly: boolean;
  lang: 'en' | 'vi';
}

export const DEFAULT_FILTER_STATE: AppFilterState = {
  tab: 'pdao',
  status: 'all',
  tag: 'all',
  ns: 'all',
  q: '',
  scOnly: false,
  lang: 'en',
};

export function readUrlState(search: string): AppFilterState {
  const params = new URLSearchParams(search);
  const rawTab = params.get('tab');
  const tab: ActiveTab = rawTab === 'rpips' || rawTab === 'pdao' || rawTab === 'timeline' ? rawTab : 'pdao';
  const rawLang = params.get('lang');
  const lang: 'en' | 'vi' = rawLang === 'vi' ? 'vi' : 'en';
  return {
    tab,
    status: params.get('status') || 'all',
    tag: params.get('tag') || 'all',
    ns: params.get('ns') || 'all',
    q: params.get('q') || '',
    scOnly: params.get('sc') === '1',
    lang,
  };
}

export function writeUrlState(state: AppFilterState): string {
  const params = new URLSearchParams();
  if (state.tab !== 'pdao') params.set('tab', state.tab);
  if (state.status !== 'all') params.set('status', state.status);
  if (state.tag !== 'all') params.set('tag', state.tag);
  if (state.ns !== 'all') params.set('ns', state.ns);
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.scOnly) params.set('sc', '1');
  if (state.lang !== 'en') params.set('lang', state.lang);
  const str = params.toString();
  return str ? `?${str}` : '';
}
