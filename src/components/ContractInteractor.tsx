import { useState } from 'react';
import { BrowserProvider, Contract, isAddress } from 'ethers';
import { Play, Eye, Send } from 'lucide-react';
import { LogKind } from '../types';

type Props = {
  contractAddress: string;
  abi: any[];
  canWrite: boolean;
  addLog: (kind: LogKind, message: string, source?: string) => void;
};

export function ContractInteractor({ contractAddress, abi, canWrite, addLog }: Props) {
  const [argMap, setArgMap] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, string>>({});
  const [busyFn, setBusyFn] = useState<string | null>(null);

  const fns = (Array.isArray(abi) ? abi : []).filter((item: any) => item?.type === 'function');
  const readFns = fns.filter((f: any) => f.stateMutability === 'view' || f.stateMutability === 'pure');
  const writeFns = fns.filter((f: any) => f.stateMutability !== 'view' && f.stateMutability !== 'pure');

  const keyFor = (fn: any) => `${fn.name}(${(fn.inputs || []).map((i: any) => i.type).join(',')})`;

  const parseArgs = (fn: any) => {
    const raw = (argMap[keyFor(fn)] || '').trim();
    if (!fn.inputs?.length) return [];
    if (!raw) throw new Error(`Enter JSON array arguments for ${fn.name}.`);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Arguments must be a JSON array.');
    return parsed;
  };

  async function callRead(fn: any) {
    const k = keyFor(fn);
    setBusyFn(k);
    try {
      if (!window.ethereum) throw new Error('Connect a wallet/provider first.');
      if (!isAddress(contractAddress)) throw new Error('Enter a valid deployed contract address.');
      const provider = new BrowserProvider(window.ethereum);
      const contract = new Contract(contractAddress, abi, provider);
      const args = parseArgs(fn);
      const out = await contract[fn.name](...args);
      const formatted = typeof out === 'bigint' ? out.toString() : JSON.stringify(out, (_key, v) => (typeof v === 'bigint' ? v.toString() : v));
      setResults((r) => ({ ...r, [k]: formatted }));
      addLog('success', `${fn.name} → ${formatted}`, 'contract');
    } catch (err: any) {
      const msg = err?.shortMessage || err?.message || 'Read call failed.';
      setResults((r) => ({ ...r, [k]: `Error: ${msg}` }));
      addLog('error', `${fn.name} failed: ${msg}`, 'contract');
    } finally {
      setBusyFn(null);
    }
  }

  async function callWrite(fn: any) {
    const k = keyFor(fn);
    setBusyFn(k);
    try {
      if (!canWrite) throw new Error('Write calls are allowed only on Hardhat Localhost or Sepolia.');
      if (!window.ethereum) throw new Error('Connect a wallet first.');
      if (!isAddress(contractAddress)) throw new Error('Enter a valid deployed contract address.');
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const contract = new Contract(contractAddress, abi, signer);
      const args = parseArgs(fn);
      const tx = await contract[fn.name](...args);
      addLog('info', `${fn.name} tx submitted: ${tx.hash}`, 'contract');
      const receipt = await tx.wait();
      const msg = `Confirmed in block ${receipt?.blockNumber ?? '?'} (${tx.hash.slice(0, 10)}…)`;
      setResults((r) => ({ ...r, [k]: msg }));
      addLog('success', `${fn.name} confirmed.`, 'contract');
    } catch (err: any) {
      const msg = err?.shortMessage || err?.message || 'Transaction failed.';
      setResults((r) => ({ ...r, [k]: `Error: ${msg}` }));
      addLog('error', `${fn.name} failed: ${msg}`, 'contract');
    } finally {
      setBusyFn(null);
    }
  }

  if (fns.length === 0) {
    return <div className="side-note">Compile or select a contract ABI to inspect callable functions.</div>;
  }

  return (
    <div className="interactor">
      {readFns.length > 0 && <div className="side-section">READ ({readFns.length})</div>}
      {readFns.map((fn: any) => {
        const k = keyFor(fn);
        return (
          <div className="fn-box" key={`r-${k}`}>
            <div className="fn-title"><Eye size={12} /> {fn.name}</div>
            {fn.inputs?.length > 0 && (
              <input
                className="fn-input"
                placeholder={`JSON args: [${fn.inputs.map((i: any) => i.name || i.type).join(', ')}]`}
                value={argMap[k] || ''}
                onChange={(e) => setArgMap((m) => ({ ...m, [k]: e.target.value }))}
              />
            )}
            <button className="ghost small-btn" disabled={busyFn === k || !contractAddress} onClick={() => callRead(fn)}>
              <Play size={11} /> Call
            </button>
            {results[k] && <div className="fn-result">{results[k]}</div>}
          </div>
        );
      })}

      {writeFns.length > 0 && <div className="side-section">WRITE ({writeFns.length})</div>}
      {writeFns.map((fn: any) => {
        const k = keyFor(fn);
        return (
          <div className="fn-box write" key={`w-${k}`}>
            <div className="fn-title"><Send size={12} /> {fn.name}</div>
            {fn.inputs?.length > 0 && (
              <input
                className="fn-input"
                placeholder={`JSON args: [${fn.inputs.map((i: any) => i.name || i.type).join(', ')}]`}
                value={argMap[k] || ''}
                onChange={(e) => setArgMap((m) => ({ ...m, [k]: e.target.value }))}
              />
            )}
            <button className="ghost small-btn" disabled={busyFn === k || !contractAddress || !canWrite} onClick={() => callWrite(fn)}>
              <Send size={11} /> Transact
            </button>
            {results[k] && <div className="fn-result">{results[k]}</div>}
          </div>
        );
      })}
    </div>
  );
}
