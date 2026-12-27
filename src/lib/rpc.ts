import {
  decodeAddress,
  decodeAddressArray,
  decodeBool,
  decodeUint256,
  encodeGetAddressCall,
  encodeZeroArgCall,
  isZeroAddress,
  ROCKET_STORAGE_ADDRESS,
} from './abi.ts';
import { CONTRACT_SPECS, PARAMETER_SPECS, PUBLIC_MAINNET_RPCS } from './pdao-registry.ts';
import type { PdaoParameterValue, PdaoSnapshot } from './url-state.ts';

interface JsonRpcResponseItem {
  id: number;
  result?: string | { number?: string; timestamp?: string };
  error?: { message?: string };
}

async function rpcBatch(rpcUrl: string, requests: unknown[]): Promise<Map<number, JsonRpcResponseItem>> {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(requests),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const payload = (await res.json()) as unknown;
  if (!Array.isArray(payload)) {
    throw new Error('Malformed batch RPC payload');
  }
  const map = new Map<number, JsonRpcResponseItem>();
  for (const item of payload as JsonRpcResponseItem[]) {
    if (typeof item?.id === 'number') {
      map.set(item.id, item);
    }
  }
  return map;
}

export async function fetchLivePdaoBrowser(): Promise<PdaoSnapshot> {
  let lastErr: unknown;
  for (const rpcUrl of PUBLIC_MAINNET_RPCS) {
    try {
      const stage1Reqs: unknown[] = [
        { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
        { jsonrpc: '2.0', id: 2, method: 'eth_getBlockByNumber', params: ['latest', false] },
      ];
      let nextId = 10;
      const addrIdMap = new Map<string, number>();
      for (const spec of CONTRACT_SPECS) {
        const id = nextId++;
        addrIdMap.set(spec.key, id);
        stage1Reqs.push({
          jsonrpc: '2.0',
          id,
          method: 'eth_call',
          params: [encodeGetAddressCall(spec.contractName), 'latest'],
        });
      }

      const stage1 = await rpcBatch(rpcUrl, stage1Reqs);
      const chainHex = stage1.get(1)?.result;
      const blockObj = stage1.get(2)?.result;
      if (
        typeof chainHex !== 'string' ||
        !blockObj ||
        typeof blockObj !== 'object' ||
        typeof blockObj.number !== 'string' ||
        typeof blockObj.timestamp !== 'string'
      ) {
        throw new Error('Incomplete block response');
      }

      const chainId = Number(BigInt(chainHex));
      const blockTag = blockObj.number;
      const blockNumber = Number(BigInt(blockObj.number));
      const blockTimestamp = new Date(Number(BigInt(blockObj.timestamp)) * 1000).toISOString();

      const contracts: Record<string, string> = {};
      for (const spec of CONTRACT_SPECS) {
        const id = addrIdMap.get(spec.key)!;
        const item = stage1.get(id);
        if (!item || typeof item.result !== 'string') {
          throw new Error(`Missing contract address for ${spec.contractName}`);
        }
        const addr = decodeAddress(item.result);
        if (isZeroAddress(addr)) {
          throw new Error(`Zero address for ${spec.contractName}`);
        }
        contracts[spec.key] = addr;
      }

      const values: Record<string, PdaoParameterValue> = {};
      const chunkSize = 25;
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
              error: item?.error?.message || 'RPC error',
            };
            return;
          }
          try {
            if (param.unit === 'bool') {
              values[param.id] = { id: param.id, raw: decodeBool(item.result) ? 'true' : 'false' };
            } else if (param.unit === 'addressList') {
              values[param.id] = { id: param.id, raw: JSON.stringify(decodeAddressArray(item.result)) };
            } else {
              values[param.id] = { id: param.id, raw: decodeUint256(item.result).toString() };
            }
          } catch (err) {
            values[param.id] = {
              id: param.id,
              raw: '',
              error: err instanceof Error ? err.message : 'Decode error',
            };
          }
        });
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
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('All public Ethereum RPCs failed');
}
