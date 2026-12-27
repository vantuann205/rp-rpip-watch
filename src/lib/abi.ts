import { keccak_256 } from '@noble/hashes/sha3';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const ROCKET_STORAGE_ADDRESS = '0x1d8f8f00cfa6758d7bE78336684788Fb0ee0Fa46';

export function bytesToHex(bytes: Uint8Array): string {
  let out = '0x';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) {
    throw new Error(`Invalid hex string length: ${hex.length}`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function keccak256Utf8(input: string): string {
  return bytesToHex(keccak_256(encoder.encode(input)));
}

export function functionSelector(signature: string): string {
  return bytesToHex(keccak_256(encoder.encode(signature)).slice(0, 4));
}

export function encodeGetAddressCall(contractName: string): { to: string; data: string } {
  const keyHash = keccak256Utf8(`contract.address${contractName}`).slice(2);
  const selector = functionSelector('getAddress(bytes32)');
  return {
    to: ROCKET_STORAGE_ADDRESS,
    data: `${selector}${keyHash}`,
  };
}

export function encodeZeroArgCall(address: string, signature: string): { to: string; data: string } {
  return {
    to: address,
    data: functionSelector(signature),
  };
}

export function decodeUint256(hex: string): bigint {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length === 0) {
    return 0n;
  }
  return BigInt(`0x${clean.slice(0, 64)}`);
}

export function decodeBool(hex: string): boolean {
  return decodeUint256(hex) !== 0n;
}

export function decodeAddress(hex: string): string {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length < 64) {
    throw new Error(`Invalid address ABI word: ${hex}`);
  }
  return `0x${clean.slice(24, 64).toLowerCase()}`;
}

export function decodeAddressArray(hex: string): string[] {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length < 128) {
    return [];
  }
  const offsetBytes = Number(BigInt(`0x${clean.slice(0, 64)}`));
  const countStart = offsetBytes * 2;
  if (clean.length < countStart + 64) {
    return [];
  }
  const count = Number(BigInt(`0x${clean.slice(countStart, countStart + 64)}`));
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const start = countStart + 64 + i * 64;
    if (clean.length < start + 64) break;
    out.push(`0x${clean.slice(start + 24, start + 64).toLowerCase()}`);
  }
  return out;
}

export function isZeroAddress(addr: string): boolean {
  return /^0x0{40}$/i.test(addr);
}

export function decodeUtf8Bytes(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function formatWeiDecimal(raw: bigint, decimals = 18, precision = 4): string {
  const negative = raw < 0n;
  const value = negative ? -raw : raw;
  const factor = 10n ** BigInt(decimals);
  const whole = value / factor;
  const frac = value % factor;
  if (frac === 0n) {
    return `${negative ? '-' : ''}${whole.toLocaleString('en-US')}`;
  }
  const fracStr = frac.toString().padStart(decimals, '0').slice(0, precision).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole.toLocaleString('en-US')}${fracStr ? `.${fracStr}` : ''}`;
}

export function formatDuration(secondsBig: bigint): string {
  const seconds = Number(secondsBig);
  if (!Number.isFinite(seconds) || seconds < 0) return `${secondsBig.toString()} s`;
  if (seconds === 0) return '0 s';
  if (seconds % 604800 === 0) {
    const w = seconds / 604800;
    return `${w} ${w === 1 ? 'week' : 'weeks'}`;
  }
  if (seconds % 86400 === 0) {
    const d = seconds / 86400;
    return `${d} ${d === 1 ? 'day' : 'days'}`;
  }
  if (seconds % 3600 === 0) {
    const h = seconds / 3600;
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  if (seconds % 60 === 0) {
    const m = seconds / 60;
    return `${m} min`;
  }
  return `${seconds.toLocaleString('en-US')} s`;
}

export function formatAnnualizedInflation(dailyRateWei: bigint): string {
  if (dailyRateWei === 0n) return '0%';
  const daily = Number(dailyRateWei) / 1e18;
  const annual = (Math.pow(daily, 365) - 1) * 100;
  if (!Number.isFinite(annual)) return 'n/a';
  return `${annual.toFixed(2)}% / yr`;
}

export function formatParamValue(
  raw: string,
  unit: 'bool' | 'eth' | 'rpl' | 'percent1e18' | 'duration' | 'epochs' | 'blocks' | 'count' | 'timestamp' | 'inflationRate' | 'addressList',
): string {
  if (unit === 'bool') {
    return raw === 'true' ? 'Enabled' : 'Disabled';
  }
  if (unit === 'addressList') {
    try {
      const list = JSON.parse(raw) as string[];
      if (!Array.isArray(list) || list.length === 0) return 'None (0)';
      return `${list.length} addr: ${list.map((a) => `${a.slice(0, 6)}...${a.slice(-4)}`).join(', ')}`;
    } catch {
      return raw;
    }
  }
  let value: bigint;
  try {
    value = BigInt(raw);
  } catch {
    return raw;
  }
  switch (unit) {
    case 'eth':
      return `${formatWeiDecimal(value, 18, 4)} ETH`;
    case 'rpl':
      return `${formatWeiDecimal(value, 18, 2)} RPL`;
    case 'percent1e18': {
      const pct = (Number(value) / 1e16);
      const formatted = Number.isInteger(pct) ? pct.toString() : pct.toFixed(2).replace(/\.?0+$/, '');
      return `${formatted}%`;
    }
    case 'duration':
      return formatDuration(value);
    case 'epochs': {
      const hours = (Number(value) * 6.4) / 60;
      const suffix = hours >= 24 ? ` (~${(hours / 24).toFixed(1)}d)` : ` (~${hours.toFixed(1)}h)`;
      return `${value.toLocaleString('en-US')} epochs${suffix}`;
    }
    case 'blocks': {
      const hours = (Number(value) * 12) / 3600;
      const suffix = hours >= 24 ? ` (~${(hours / 24).toFixed(1)}d)` : ` (~${hours.toFixed(1)}h)`;
      return `${value.toLocaleString('en-US')} blocks${suffix}`;
    }
    case 'timestamp': {
      if (value === 0n) return 'Not set';
      const ms = Number(value) * 1000;
      return new Date(ms).toISOString().slice(0, 10);
    }
    case 'inflationRate':
      return formatAnnualizedInflation(value);
    case 'count':
    default:
      return value.toLocaleString('en-US');
  }
}
