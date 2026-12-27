import type { StakeholderTag } from './pdao-registry.ts';

export interface RpipRecord {
  number: number;
  filename: string;
  title: string;
  description: string;
  author: string;
  status: string;
  type: string;
  category: string | null;
  created: string | null;
  requires: string[];
  discussionsTo: string | null;
  voteTo: string | null;
  voteDate: string | null;
  voteResult: string | null;
  abstract: string;
  tags: StakeholderTag[];
  url: string;
  githubUrl: string;
}

export interface RpipTransition {
  rpip: number;
  title: string;
  date: string;
  commitSha: string;
  commitUrl: string;
  fromStatus: string | null;
  toStatus: string;
  message: string;
}

export interface RpipPullRequest {
  number: number;
  title: string;
  author: string;
  updatedAt: string;
  url: string;
  draft: boolean;
  tags: StakeholderTag[];
}

export interface RpipSnapshot {
  generatedAt: string;
  repo: string;
  headSha: string;
  headDate: string;
  totalCount: number;
  rpips: RpipRecord[];
  transitions: RpipTransition[];
  openPrs: RpipPullRequest[];
}

export function stripQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function parseFrontmatter(markdown: string): {
  meta: Record<string, string>;
  body: string;
} {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: normalized };
  }
  const meta: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = stripQuotes(line.slice(colon + 1));
    meta[key] = val;
  }
  return { meta, body: match[2] };
}

export function extractAbstract(body: string, maxLen = 320): string {
  const match = body.match(/##\s+Abstract\s*\n+([\s\S]*?)(?:\n##\s+|$)/i);
  const raw = match ? match[1] : body.split(/\n{2,}/)[0] || '';
  const cleaned = raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

export function parseRequires(raw: string | undefined): string[] {
  if (!raw) return [];
  const matches = raw.match(/\d+/g);
  return matches ? Array.from(new Set(matches.map((n) => `RPIP-${n}`))) : [];
}

export function classifyStakeholders(text: string): StakeholderTag[] {
  const t = text.toLowerCase();
  const tags = new Set<StakeholderTag>();

  if (/\breth\b|liquid stak|deposit pool|exchange rate|collateral/.test(t)) tags.add('rETH');
  if (/\bnode operator\b|\bminipool\b|\bbond\b|\bsmoothing pool\b|\bno\b/.test(t)) tags.add('NO');
  if (/\brpl\b|tokenomics|inflation|auction|rewards?\s+tree|stake\s+ratio|fee\s+switch|vote\s+eligible/.test(t)) {
    tags.add('RPL');
  }
  if (/\bpdao\b|governance|proposal|quorum|snapshot|rocketdash|signaling|gmc|imc|grant|treasury|charter|budget|bounty/.test(t)) {
    tags.add('pDAO');
  }
  if (/\bsmartnode\b|\bcli\b|\bclient\b|\bexecution\b|\bconsensus\b|\bfork\b|\bupgrade\b/.test(t)) {
    tags.add('Smartnode');
  }
  if (/\bmegapool\b|\bsaturn\b|\bexpress queue\b|\bforced exit\b|\bexit\b/.test(t)) {
    tags.add('Megapool');
  }
  if (/\bodao\b|\boracle\s+dao\b|\btrusted node\b|\bscrub\b|\bpenalty\b/.test(t)) {
    tags.add('oDAO');
  }
  if (/\bsecurity council\b|\bveto\b|\bcantina\b|\baudit\b|\bguardian\b|\bemergency\b|\bguardrail\b/.test(t)) {
    tags.add('Security');
  }

  if (tags.size === 0) {
    tags.add('pDAO');
  }
  return Array.from(tags);
}

export function normalizeStatus(raw: string | undefined): string {
  const val = (raw ?? 'Draft').trim();
  const lower = val.toLowerCase();
  if (lower.startsWith('final')) return 'Final';
  if (lower.startsWith('living')) return 'Living';
  if (lower.startsWith('review')) return 'Review';
  if (lower.startsWith('draft')) return 'Draft';
  if (lower.startsWith('stagnant')) return 'Stagnant';
  if (lower.startsWith('withdrawn')) return 'Withdrawn';
  if (lower.startsWith('obsolete') || lower.startsWith('superseded')) return 'Obsolete';
  return val;
}

export function parseRpipFile(filename: string, content: string): RpipRecord | null {
  const { meta, body } = parseFrontmatter(content);
  const numMatch = filename.match(/RPIP-(\d+)\.md$/i);
  const num = Number(meta.rpip || (numMatch ? numMatch[1] : NaN));
  if (!Number.isFinite(num)) return null;

  const title = meta.title || filename.replace(/\.md$/i, '');
  const description = meta.description || '';
  const abstract = extractAbstract(body);
  const tags = classifyStakeholders(`${title}\n${description}\n${abstract}`);
  const cleanUrl = (v: string | undefined): string | null => {
    if (!v) return null;
    const trimmed = v.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : null;
  };

  return {
    number: num,
    filename,
    title,
    description,
    author: meta.author || 'Rocket Pool Community',
    status: normalizeStatus(meta.status),
    type: meta.type || 'Informational',
    category: meta.category || null,
    created: meta.created && /^\d{4}-\d{2}-\d{2}$/.test(meta.created) ? meta.created : null,
    requires: parseRequires(meta.requires),
    discussionsTo: cleanUrl(meta['discussions-to']),
    voteTo: cleanUrl(meta['vote-to']),
    voteDate: meta['vote-date'] || null,
    voteResult: meta['vote-result'] || null,
    abstract,
    tags,
    url: `https://rpips.rocketpool.net/RPIPs/RPIP-${num}`,
    githubUrl: `https://github.com/rocket-pool/RPIPs/blob/main/RPIPs/${filename}`,
  };
}

export function detectStatusDiff(patchText: string): { fromStatus: string | null; toStatus: string } | null {
  const lines = patchText.replace(/\r\n/g, '\n').split('\n');
  let removed: string | null = null;
  let added: string | null = null;

  for (const line of lines) {
    if (line.startsWith('---') || line.startsWith('+++')) continue;
    const rem = line.match(/^-\s*status\s*:\s*(.+)$/i);
    if (rem && removed === null) {
      removed = normalizeStatus(stripQuotes(rem[1]));
    }
    const add = line.match(/^\+\s*status\s*:\s*(.+)$/i);
    if (add && added === null) {
      added = normalizeStatus(stripQuotes(add[1]));
    }
  }

  if (!added) return null;
  if (removed && removed === added) return null;
  return { fromStatus: removed, toStatus: added };
}
