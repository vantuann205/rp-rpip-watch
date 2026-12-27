import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decodeAddress,
  decodeAddressArray,
  decodeBool,
  decodeUint256,
  encodeGetAddressCall,
  encodeZeroArgCall,
  isZeroAddress,
  ROCKET_STORAGE_ADDRESS,
} from '../src/lib/abi.ts';
import { CONTRACT_SPECS, PARAMETER_SPECS, PUBLIC_MAINNET_RPCS } from '../src/lib/pdao-registry.ts';
import { classifyStakeholders, detectStatusDiff, parseRpipFile } from '../src/lib/rpip-parser.ts';
import { diffPdaoValues } from '../src/lib/url-state.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'src', 'data');
const PUBLIC_DATA_DIR = path.join(ROOT, 'public', 'data');

async function rpcBatch(rpcUrl, requests) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(requests),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status} from ${rpcUrl}`);
  const payload = await res.json();
  if (!Array.isArray(payload)) {
    throw new Error(`Unexpected RPC response from ${rpcUrl}`);
  }
  return new Map(payload.map((item) => [item.id, item]));
}

async function fetchLivePdao() {
  let lastErr;
  for (const rpcUrl of PUBLIC_MAINNET_RPCS) {
    try {
      const headReq = [
        { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
        { jsonrpc: '2.0', id: 2, method: 'eth_getBlockByNumber', params: ['latest', false] },
      ];
      let nextId = 10;
      const addrIdMap = new Map();
      for (const spec of CONTRACT_SPECS) {
        const call = encodeGetAddressCall(spec.contractName);
        const id = nextId++;
        addrIdMap.set(spec.key, id);
        headReq.push({ jsonrpc: '2.0', id, method: 'eth_call', params: [call, 'latest'] });
      }

      const stage1 = await rpcBatch(rpcUrl, headReq);
      const chainHex = stage1.get(1)?.result;
      const block = stage1.get(2)?.result;
      if (!chainHex || !block?.number || !block?.timestamp) {
        throw new Error(`Incomplete block header from ${rpcUrl}`);
      }
      const chainId = Number(BigInt(chainHex));
      const blockTag = block.number;
      const blockNumber = Number(BigInt(block.number));
      const blockTimestamp = new Date(Number(BigInt(block.timestamp)) * 1000).toISOString();

      const contracts = {};
      for (const spec of CONTRACT_SPECS) {
        const resp = stage1.get(addrIdMap.get(spec.key));
        if (!resp?.result) throw new Error(`Missing address result for ${spec.contractName}`);
        const addr = decodeAddress(resp.result);
        if (isZeroAddress(addr)) {
          throw new Error(`Zero address returned for ${spec.contractName}`);
        }
        contracts[spec.key] = addr;
      }

      // Query all parameters pinned to the exact same blockTag in chunks of 30
      const values = {};
      const chunkSize = 30;
      for (let i = 0; i < PARAMETER_SPECS.length; i += chunkSize) {
        const chunk = PARAMETER_SPECS.slice(i, i + chunkSize);
        const reqs = chunk.map((param, idx) => ({
          jsonrpc: '2.0',
          id: 100 + i + idx,
          method: 'eth_call',
          params: [encodeZeroArgCall(contracts[param.contract], param.getter), blockTag],
        }));
        const resMap = await rpcBatch(rpcUrl, reqs);
        chunk.forEach((param, idx) => {
          const item = resMap.get(100 + i + idx);
          if (!item || item.error || typeof item.result !== 'string') {
            values[param.id] = {
              id: param.id,
              raw: '',
              error: item?.error?.message || 'RPC call failed',
            };
            return;
          }
          try {
            if (param.unit === 'bool') {
              values[param.id] = { id: param.id, raw: decodeBool(item.result) ? 'true' : 'false' };
            } else if (param.unit === 'addressList') {
              values[param.id] = {
                id: param.id,
                raw: JSON.stringify(decodeAddressArray(item.result)),
              };
            } else {
              values[param.id] = { id: param.id, raw: decodeUint256(item.result).toString() };
            }
          } catch (err) {
            values[param.id] = {
              id: param.id,
              raw: '',
              error: err instanceof Error ? err.message : 'Decode failed',
            };
          }
        });
      }

      const errorCount = Object.values(values).filter((v) => v.error).length;
      if (errorCount > PARAMETER_SPECS.length / 4) {
        throw new Error(`Too many RPC getter errors (${errorCount}) from ${rpcUrl}`);
      }

      return {
        generatedAt: new Date().toISOString(),
        chainId,
        rpcUrl,
        blockNumber,
        blockTimestamp,
        rocketStorage: ROCKET_STORAGE_ADDRESS,
        contracts,
        values,
      };
    } catch (err) {
      lastErr = err;
      console.warn(`[pDAO] RPC ${rpcUrl} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw lastErr || new Error('All public Ethereum RPCs failed');
}

function fetchRpipsFromGit() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-rpips-'));
  try {
    execFileSync(
      'git',
      ['clone', '--depth=250', '--single-branch', 'https://github.com/rocket-pool/RPIPs.git', tmpDir],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    const headSha = execFileSync('git', ['-C', tmpDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const headDate = execFileSync('git', ['-C', tmpDir, 'show', '-s', '--format=%cI', 'HEAD'], {
      encoding: 'utf8',
    }).trim();

    const rpipsDir = path.join(tmpDir, 'RPIPs');
    const files = fs
      .readdirSync(rpipsDir)
      .filter((f) => /^RPIP-\d+\.md$/i.test(f))
      .sort((a, b) => {
        const na = Number(a.match(/\d+/)[0]);
        const nb = Number(b.match(/\d+/)[0]);
        return nb - na;
      });

    const rpips = [];
    const titleByNumber = new Map();
    for (const file of files) {
      const content = fs.readFileSync(path.join(rpipsDir, file), 'utf8');
      const parsed = parseRpipFile(file, content);
      if (parsed) {
        rpips.push(parsed);
        titleByNumber.set(parsed.number, parsed.title);
      }
    }

    // Parse real git status transitions from recent commit history touching RPIPs/
    const rawLog = execFileSync(
      'git',
      ['-C', tmpDir, 'log', '-n', '200', '--format=@@@%H|%cI|%s', '-p', '-U0', '--', 'RPIPs/RPIP-*.md'],
      { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    );

    const transitions = [];
    const commits = rawLog.split('@@@').filter(Boolean);
    for (const block of commits) {
      const newlineIdx = block.indexOf('\n');
      const header = newlineIdx === -1 ? block : block.slice(0, newlineIdx);
      const patchBody = newlineIdx === -1 ? '' : block.slice(newlineIdx + 1);
      const parts = header.split('|');
      const sha = parts[0]?.trim() || '';
      const date = parts[1]?.trim() || '';
      const message = parts.slice(2).join('|').trim();
      if (!sha || !patchBody) continue;

      const fileDiffs = patchBody.split(/^diff --git /m).slice(1);
      for (const fileDiff of fileDiffs) {
        const pathMatch = fileDiff.match(/b\/RPIPs\/RPIP-(\d+)\.md/);
        if (!pathMatch) continue;
        const rpipNum = Number(pathMatch[1]);
        const diff = detectStatusDiff(fileDiff);
        if (!diff) continue;
        transitions.push({
          rpip: rpipNum,
          title: titleByNumber.get(rpipNum) || `RPIP-${rpipNum}`,
          date,
          commitSha: sha.slice(0, 7),
          commitUrl: `https://github.com/rocket-pool/RPIPs/commit/${sha}`,
          fromStatus: diff.fromStatus,
          toStatus: diff.toStatus,
          message,
        });
      }
    }

    // Deduplicate identical (rpip, sha) transitions and keep newest 60
    const seen = new Set();
    const deduped = [];
    for (const tr of transitions) {
      const key = `${tr.rpip}:${tr.commitSha}:${tr.toStatus}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(tr);
    }

    return { headSha, headDate, rpips, transitions: deduped.slice(0, 60) };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function fetchOpenPrs() {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'rp-rpip-watch/0.1',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch('https://api.github.com/repos/rocket-pool/RPIPs/pulls?state=open&per_page=30', {
    headers,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    console.warn(`[RPIPs] Open PR fetch HTTP ${res.status}; keeping empty/previous list.`);
    return null;
  }
  const data = await res.json();
  if (!Array.isArray(data)) return null;
  return data.map((pr) => ({
    number: pr.number,
    title: String(pr.title || ''),
    author: String(pr.user?.login || 'unknown'),
    updatedAt: String(pr.updated_at || ''),
    url: String(pr.html_url || ''),
    draft: Boolean(pr.draft),
    tags: classifyStakeholders(`${pr.title || ''}\n${pr.body || ''}`),
  }));
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });

  console.log('[1/3] Cloning rocket-pool/RPIPs and extracting frontmatter + status diffs...');
  const gitData = fetchRpipsFromGit();
  console.log(`  -> Parsed ${gitData.rpips.length} RPIPs and ${gitData.transitions.length} status transitions (HEAD ${gitData.headSha.slice(0, 7)})`);

  console.log('[2/3] Fetching open PRs from rocket-pool/RPIPs...');
  let openPrs = await fetchOpenPrs();
  const prevRpipsPath = path.join(DATA_DIR, 'rpips-snapshot.json');
  if (!openPrs && fs.existsSync(prevRpipsPath)) {
    const prev = JSON.parse(fs.readFileSync(prevRpipsPath, 'utf8'));
    openPrs = Array.isArray(prev.openPrs) ? prev.openPrs : [];
  }
  openPrs = openPrs || [];
  console.log(`  -> Found ${openPrs.length} open PRs`);

  const rpipSnapshot = {
    generatedAt: new Date().toISOString(),
    repo: 'rocket-pool/RPIPs',
    headSha: gitData.headSha,
    headDate: gitData.headDate,
    totalCount: gitData.rpips.length,
    rpips: gitData.rpips,
    transitions: gitData.transitions,
    openPrs,
  };

  console.log('[3/3] Querying live Ethereum mainnet pDAO parameters via RocketStorage...');
  const pdaoSnapshot = await fetchLivePdao();
  const okCount = Object.values(pdaoSnapshot.values).filter((v) => !v.error).length;
  const errEntries = Object.entries(pdaoSnapshot.values).filter(([, v]) => v.error);
  console.log(`  -> Block #${pdaoSnapshot.blockNumber} (${pdaoSnapshot.rpcUrl}) | ${okCount}/${PARAMETER_SPECS.length} getters OK`);
  for (const [k, v] of errEntries) {
    console.warn(`  ! Error on ${k}: ${v.error}`);
  }

  // Track persistent history of parameter diffs across scheduled snapshots
  const prevPdaoPath = path.join(DATA_DIR, 'pdao-snapshot.json');
  const historyPath = path.join(DATA_DIR, 'pdao-history.json');
  let history = { snapshotsChecked: 0, lastCheckedBlock: 0, events: [] };
  if (fs.existsSync(historyPath)) {
    try {
      history = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
    } catch {
      history = { snapshotsChecked: 0, lastCheckedBlock: 0, events: [] };
    }
  }
  if (fs.existsSync(prevPdaoPath)) {
    const prevPdao = JSON.parse(fs.readFileSync(prevPdaoPath, 'utf8'));
    const metaMap = new Map(PARAMETER_SPECS.map((p) => [p.id, { settingPath: p.settingPath, contract: p.contract, unit: p.unit }]));
    const diffs = diffPdaoValues(prevPdao.values || {}, pdaoSnapshot.values, metaMap);
    for (const d of diffs) {
      history.events.unshift({
        detectedAt: pdaoSnapshot.blockTimestamp,
        blockNumber: pdaoSnapshot.blockNumber,
        id: d.id,
        settingPath: d.settingPath,
        contract: d.contract,
        previousRaw: d.previousRaw,
        currentRaw: d.currentRaw,
      });
    }
    history.events = history.events.slice(0, 100);
  }
  history.snapshotsChecked = (history.snapshotsChecked || 0) + 1;
  history.lastCheckedBlock = pdaoSnapshot.blockNumber;

  fs.writeFileSync(prevRpipsPath, JSON.stringify(rpipSnapshot, null, 2) + '\n', 'utf8');
  fs.writeFileSync(prevPdaoPath, JSON.stringify(pdaoSnapshot, null, 2) + '\n', 'utf8');
  fs.writeFileSync(historyPath, JSON.stringify(history, null, 2) + '\n', 'utf8');

  // Public static JSON endpoints for bots/tools
  fs.writeFileSync(path.join(PUBLIC_DATA_DIR, 'rpips.json'), JSON.stringify(rpipSnapshot, null, 2) + '\n', 'utf8');
  fs.writeFileSync(
    path.join(PUBLIC_DATA_DIR, 'pdao.json'),
    JSON.stringify({ ...pdaoSnapshot, history: history.events }, null, 2) + '\n',
    'utf8',
  );
  console.log('Done! Wrote snapshots to src/data/ and public/data/.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
