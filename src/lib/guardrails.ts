export interface GuardrailRule {
  min?: bigint;
  minExclusive?: boolean;
  max?: bigint;
  maxExclusive?: boolean;
  noteEn: string;
  noteVi: string;
}

const DAY = 86400n;
const HOUR = 3600n;
const MINUTE = 60n;
const WEEK = 7n * DAY;
const E18 = 10n ** 18n;
const PCT = 10n ** 16n;

// Rules cross-checked directly against Solidity require() statements in
// rocket-pool/rocketpool contracts/contract/dao/protocol/settings/*.sol.
export const VERIFIED_GUARDRAILS: Record<string, GuardrailRule> = {
  'megapool.time.before.dissolve': {
    min: 10n * DAY,
    max: 60n * DAY,
    noteEn: 'update require(): 10–60 days (live value may reflect deploy/initial setting)',
    noteVi: 'require() khi cập nhật: 10–60 ngày (giá trị live có thể từ lúc deploy ban đầu)',
  },
  'megapool.dissolve.penalty': {
    min: E18 / 100n,
    noteEn: 'update require(): >= 0.01 ETH',
    noteVi: 'require() khi cập nhật: >= 0.01 ETH',
  },
  'maximum.megapool.eth.penalty': {
    min: 300n * E18,
    max: 5000n * E18,
    noteEn: 'update require(): 300–5,000 ETH',
    noteVi: 'require() khi cập nhật: 300–5,000 ETH',
  },
  'notify.threshold': {
    min: 19n,
    max: 456n,
    noteEn: 'update require(): 19–456 epochs',
    noteVi: 'require() khi cập nhật: 19–456 epochs',
  },
  'late.notify.fine': {
    min: E18 / 100n,
    max: E18 / 2n,
    noteEn: 'update require(): 0.01–0.5 ETH',
    noteVi: 'require() khi cập nhật: 0.01–0.5 ETH',
  },
  'user.distribute.delay': {
    min: 225n,
    max: 13500n,
    noteEn: 'update require(): 225–13,500 epochs',
    noteVi: 'require() khi cập nhật: 225–13,500 epochs',
  },
  'user.distribute.delay.shortfall': {
    min: 6750n,
    max: 40500n,
    noteEn: 'update require(): 6,750–40,500 epochs',
    noteVi: 'require() khi cập nhật: 6,750–40,500 epochs',
  },
  'megapool.penalty.threshold': {
    min: 51n * PCT,
    noteEn: 'update require(): >= 51%',
    noteVi: 'require() khi cập nhật: >= 51%',
  },
  'node.voting.power.stake.maximum': {
    min: E18,
    max: 5n * E18,
    noteEn: 'update require(): 100%–500%',
    noteVi: 'require() khi cập nhật: 100%–500%',
  },
  'security.members.quorum': {
    min: 51n * PCT,
    max: 75n * PCT,
    noteEn: 'update require(): 51%–75%',
    noteVi: 'require() khi cập nhật: 51%–75%',
  },
  'security.members.leave.time': {
    max: 14n * DAY,
    maxExclusive: true,
    noteEn: 'update require(): < 14 days (constructor default is 4 weeks)',
    noteVi: 'require() khi cập nhật: < 14 ngày (mặc định constructor là 4 tuần)',
  },
  'security.proposal.vote.time': {
    min: DAY,
    noteEn: 'update require(): >= 1 day',
    noteVi: 'require() khi cập nhật: >= 1 ngày',
  },
  'security.proposal.execute.time': {
    min: DAY,
    noteEn: 'update require(): >= 1 day',
    noteVi: 'require() khi cập nhật: >= 1 ngày',
  },
  'security.proposal.action.time': {
    min: DAY,
    noteEn: 'update require(): >= 1 day',
    noteVi: 'require() khi cập nhật: >= 1 ngày',
  },
  'security.upgradeveto.quorum': {
    min: 33n * PCT,
    max: 100n * PCT,
    noteEn: 'update require(): 33%–100%',
    noteVi: 'require() khi cập nhật: 33%–100%',
  },
  'security.upgrade.delay': {
    min: DAY,
    max: 30n * DAY,
    noteEn: 'update require(): 1–30 days',
    noteVi: 'require() khi cập nhật: 1–30 ngày',
  },
  'proposal.vote.delay.time': {
    min: WEEK,
    noteEn: 'update require(): >= 1 week',
    noteVi: 'require() khi cập nhật: >= 1 tuần',
  },
  'proposal.vote.phase1.time': {
    min: DAY,
    noteEn: 'update require(): >= 1 day',
    noteVi: 'require() khi cập nhật: >= 1 ngày',
  },
  'proposal.vote.phase2.time': {
    min: DAY,
    noteEn: 'update require(): >= 1 day',
    noteVi: 'require() khi cập nhật: >= 1 ngày',
  },
  'proposal.execute.time': {
    min: WEEK,
    noteEn: 'update require(): >= 1 week',
    noteVi: 'require() khi cập nhật: >= 1 tuần',
  },
  'proposal.challenge.period': {
    min: 30n * MINUTE,
    noteEn: 'update require(): >= 30 minutes',
    noteVi: 'require() khi cập nhật: >= 30 phút',
  },
  'minipool.launch.timeout': {
    min: 12n * HOUR,
    noteEn: 'update require(): >= 12 hours',
    noteVi: 'require() khi cập nhật: >= 12 giờ',
  },
  'auction.lot.duration': {
    min: 7200n,
    noteEn: 'update require(): >= 7,200 blocks (~1 day; stored in blocks per Solidity)',
    noteVi: 'require() khi cập nhật: >= 7.200 block (~1 ngày; contract lưu theo block)',
  },
};

export type GuardrailStatus = 'ok' | 'outside' | 'unchecked';

export function checkGuardrail(paramId: string, raw: string): GuardrailStatus {
  const rule = VERIFIED_GUARDRAILS[paramId];
  if (!rule || !raw || raw === 'true' || raw === 'false' || raw.startsWith('[')) {
    return 'unchecked';
  }
  let value: bigint;
  try {
    value = BigInt(raw);
  } catch {
    return 'unchecked';
  }
  if (rule.min !== undefined) {
    if (rule.minExclusive ? value <= rule.min : value < rule.min) return 'outside';
  }
  if (rule.max !== undefined) {
    if (rule.maxExclusive ? value >= rule.max : value > rule.max) return 'outside';
  }
  return 'ok';
}
