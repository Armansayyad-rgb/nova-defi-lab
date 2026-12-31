import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileSolidity } from '../server/services/compiler.mjs';
import { calculateFlashLoanFee, applySlippage, evaluateOpportunityRisk } from '../server/services/riskEngine.mjs';
import { buildEvaluatedOpportunity } from '../server/services/arbitrageEngine.mjs';
import { JsonStore, DEFAULT_RISK_CONFIG } from '../server/services/store.mjs';
import { createNovaServer } from '../server/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nodeModulesDir = path.join(root, 'node_modules');

test('compiler compiles upgraded MultiHopSwap.sol with OpenZeppelin imports', () => {
  const source = fs.readFileSync(path.join(root, 'contracts/MultiHopSwap.sol'), 'utf8');
  const res = compileSolidity({ source, entryFile: 'MultiHopSwap.sol', nodeModulesDir });
  assert.equal(res.ok, true, res.error || 'expected compile success');
  assert.equal(res.artifact.contractName, 'MultiHopSwap');
  assert.ok(res.artifact.bytecode.startsWith('0x'));
  assert.ok(res.artifact.byteSize > 100);
});

test('compiler compiles multi-file ArbitrageExecutor.sol with interfaces', () => {
  const files = {
    'contracts/interfaces/IDexInterfaces.sol': fs.readFileSync(path.join(root, 'contracts/interfaces/IDexInterfaces.sol'), 'utf8'),
    'contracts/ArbitrageExecutor.sol': fs.readFileSync(path.join(root, 'contracts/ArbitrageExecutor.sol'), 'utf8')
  };
  const res = compileSolidity({
    files,
    entryFile: 'contracts/ArbitrageExecutor.sol',
    contractName: 'ArbitrageExecutor',
    nodeModulesDir
  });
  assert.equal(res.ok, true, res.error || 'expected ArbitrageExecutor compile success');
  assert.equal(res.artifact.contractName, 'ArbitrageExecutor');
  assert.ok(res.artifact.abi.some((item) => item.name === 'executeFlashLoanArbitrage'));
  assert.ok(res.artifact.abi.some((item) => item.name === 'executeOperation'));
});

test('compiler rejects syntax errors with diagnostics', () => {
  const res = compileSolidity({ source: 'pragma solidity ^0.8.24; contract Broken { oops }', nodeModulesDir });
  assert.equal(res.ok, false);
  assert.ok(res.diagnostics.some((d) => d.severity === 'error'));
});

test('risk engine calculates flash loan fee, slippage, and qualifies/rejects opportunities', () => {
  assert.equal(calculateFlashLoanFee(1_000_000n, 5), 500n);
  assert.equal(applySlippage(10_000n, 50), 9_950n);

  const quote = {
    source: 'on-chain',
    chainId: 31337,
    quotedAt: Date.now(),
    tokenIn: '0x0000000000000000000000000000000000000001',
    tokenOut: '0x0000000000000000000000000000000000000002',
    tokenInDecimals: 18,
    tokenOutDecimals: 6,
    amountIn: '1',
    amountInRaw: (10n ** 18n).toString(),
    intermediateAmountOut: '3000',
    intermediateAmountOutRaw: (3000n * 10n ** 6n).toString(),
    finalAmountOut: '1.05',
    finalAmountOutRaw: (105n * 10n ** 16n).toString(),
    grossDelta: '0.05',
    grossDeltaRaw: (5n * 10n ** 16n).toString(),
    grossSpreadBps: 500,
    estimatedGasUnits: 320000,
    liquidityRaw: (1000n * 10n ** 18n).toString(),
    priceImpactBps: 30,
    legA: { dexType: 'v2', address: '0x0000000000000000000000000000000000000003' },
    legB: { dexType: 'v2', address: '0x0000000000000000000000000000000000000004' }
  };

  const evaluated = buildEvaluatedOpportunity(quote, DEFAULT_RISK_CONFIG, 10_000_000_000n, { useFlashLoan: true });
  assert.equal(evaluated.status, 'QUALIFIED');
  assert.equal(evaluated.passedRisk, true);

  const stale = evaluateOpportunityRisk({ ...evaluated, quotedAt: Date.now() - 120_000 }, DEFAULT_RISK_CONFIG);
  assert.equal(stale.passed, false);
  assert.ok(stale.reasons.some((r) => r.includes('stale')));

  const stopped = evaluateOpportunityRisk(evaluated, { ...DEFAULT_RISK_CONFIG, emergencyStop: true });
  assert.equal(stopped.passed, false);
});

test('JsonStore persists state across restart', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-store-test-'));
  const store1 = new JsonStore(tmpDir, root);
  store1.load();
  store1.recordOpportunity({ id: 'opp-persist-1', chainId: 31337, status: 'QUALIFIED' });
  store1.recordExecution({ id: 'exec-persist-1', chainId: 31337, mode: 'simulation', status: 'SIMULATED_READY' });

  const store2 = new JsonStore(tmpDir, root);
  store2.load();
  assert.equal(store2.state.opportunities.length, 1);
  assert.equal(store2.state.opportunities[0].id, 'opp-persist-1');
  assert.equal(store2.state.executions.length, 1);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Express API health, networks (SushiSwap verified), rename, compiler versions, multihop validation, and mainnet lock', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-api-test-'));
  const nova = createNovaServer({ dataDir: tmpDir, root });
  await new Promise((resolve) => nova.server.listen(0, '127.0.0.1', resolve));
  const addr = nova.server.address();
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.allowMainnetExecution, false);

    const nets = await fetch(`${base}/api/networks`).then((r) => r.json());
    const mainnet = nets.networks.find((n) => n.chainId === 1);
    assert.equal(mainnet.writeAllowed, false);
    assert.equal(mainnet.protocols.sushiSwapV2.available, true);
    assert.equal(mainnet.protocols.sushiSwapV2.router02, '0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F');

    const compVersions = await fetch(`${base}/api/compiler/versions`).then((r) => r.json());
    assert.ok(Array.isArray(compVersions.installed) && compVersions.installed.length >= 1);

    // File create & rename
    await fetch(`${base}/api/workspace/files`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'contracts/Temp.sol', content: '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\ncontract Temp {}' })
    });
    const renameRes = await fetch(`${base}/api/workspace/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldName: 'contracts/Temp.sol', newName: 'contracts/TempRenamed.sol' })
    }).then((r) => r.json());
    assert.equal(renameRes.ok, true);
    assert.ok(renameRes.files['contracts/TempRenamed.sol']);

    // Multi-hop validation
    const mhBad = await fetch(`${base}/api/quotes/multihop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chainId: 31337, amountIn: '1', legs: [] })
    });
    assert.equal(mhBad.status, 400);

    const blockedMainnetSim = await fetch(`${base}/api/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        opportunity: { id: 'opp-m1', chainId: 1, estimatedNetProfit: '0.1', estimatedGasCostEth: '0.002', tokenIn: '0x0000000000000000000000000000000000000001', tokenOut: '0x0000000000000000000000000000000000000002', amountInRaw: '1000000000000000000', estimatedNetProfitRaw: '100000000000000000' }
      })
    }).then((r) => r.json());
    assert.equal(blockedMainnetSim.status, 'SIMULATED_BLOCKED');

    const mainnetLiveRes = await fetch(`${base}/api/executions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chainId: 1, mode: 'live', status: 'ATTEMPT' })
    });
    assert.equal(mainnetLiveRes.status, 403);

    const stopRes = await fetch(`${base}/api/scanner/emergency-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: true })
    }).then((r) => r.json());
    assert.equal(stopRes.emergencyStop, true);

    const blockedStart = await fetch(`${base}/api/scanner/start`, { method: 'POST' });
    assert.equal(blockedStart.status, 409);

    const badRisk = await fetch(`${base}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ riskConfig: { maxSlippageBps: 9999 } })
    });
    assert.equal(badRisk.status, 400);
  } finally {
    nova.shutdown();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
