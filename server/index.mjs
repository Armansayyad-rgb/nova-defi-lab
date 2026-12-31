import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { loadEnv } from './config/env.mjs';
import { NETWORKS, WRITE_ALLOWED_CHAIN_IDS } from './config/networks.mjs';
import { StructuredLogger } from './services/logger.mjs';
import { JsonStore } from './services/store.mjs';
import { compileSolidity, getInstalledSolcVersion } from './services/compiler.mjs';
import { DexEngine } from './services/dexEngine.mjs';
import { ArbitrageEngine, buildEvaluatedOpportunity } from './services/arbitrageEngine.mjs';
import { evaluateOpportunityRisk, sanitizeRiskConfig } from './services/riskEngine.mjs';

export function createNovaServer(overrides = {}) {
  const env = { ...loadEnv(), ...overrides };
  const store = new JsonStore(env.dataDir, env.root);
  store.load();

  let wsClients = new Set();
  const broadcast = (event, data) => {
    const payload = JSON.stringify({ event, data, timestamp: new Date().toISOString() });
    for (const ws of wsClients) {
      if (ws.readyState === 1) {
        try { ws.send(payload); } catch { /* ignore dead socket */ }
      }
    }
  };

  const logger = new StructuredLogger(env.maxLogEntries, (entry) => {
    store.state.logs.push(entry);
    if (store.state.logs.length > env.maxLogEntries) {
      store.state.logs = store.state.logs.slice(-env.maxLogEntries);
    }
    broadcast('log', entry);
  });
  logger.hydrate(store.state.logs);

  const dexEngine = new DexEngine(env, logger);
  const arbEngine = new ArbitrageEngine(store, dexEngine, logger, broadcast);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const origin = req.headers.origin;
    if (origin && env.allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-API-Token');
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  const rateMap = new Map();
  app.use('/api', (req, res, next) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    const bucket = rateMap.get(ip) || { count: 0, resetAt: now + env.rateLimitWindowMs };
    if (now > bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + env.rateLimitWindowMs;
    }
    bucket.count += 1;
    rateMap.set(ip, bucket);
    if (bucket.count > env.rateLimitMaxRequests) {
      return res.status(429).json({ error: 'Rate limit exceeded. Retry shortly.' });
    }
    next();
  });

  const requireAuth = (req, res, next) => {
    if (!env.apiAuthToken) return next();
    const provided = req.headers['x-api-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (provided !== env.apiAuthToken) {
      return res.status(401).json({ error: 'Unauthorized: invalid or missing API token.' });
    }
    next();
  };

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'nova-defi-lab-api',
      version: '3.1.0',
      compiler: getInstalledSolcVersion(),
      allowMainnetExecution: false,
      scanner: arbEngine.getStatus(),
      counts: {
        files: Object.keys(store.state.workspaceFiles).length,
        opportunities: store.state.opportunities.length,
        executions: store.state.executions.length,
        deployments: store.state.deployments.length
      },
      uptimeSeconds: Math.floor(process.uptime())
    });
  });

  app.get('/api/networks', (_req, res) => {
    const networks = Object.values(NETWORKS).map((n) => ({
      ...n,
      rpcConfigured: Boolean(env.rpcUrls[n.chainId])
    }));
    res.json({ networks, defaultChainId: env.defaultChainId });
  });

  // --- Workspace Files (Create, Save, Rename, Delete) ---
  app.get('/api/workspace/files', (_req, res) => {
    res.json({ files: store.state.workspaceFiles });
  });

  app.put('/api/workspace/files', requireAuth, (req, res) => {
    const { name, content } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.includes('..') || path.isAbsolute(name)) {
      return res.status(400).json({ error: 'Valid relative filename is required.' });
    }
    if (typeof content !== 'string') {
      return res.status(400).json({ error: 'File content string is required.' });
    }
    const clean = name.trim().replace(/\\/g, '/');
    store.state.workspaceFiles[clean] = content;
    store.save();
    res.json({ ok: true, name: clean, files: store.state.workspaceFiles });
  });

  app.post('/api/workspace/rename', requireAuth, (req, res) => {
    const oldName = String(req.body?.oldName || '').trim().replace(/\\/g, '/');
    const newName = String(req.body?.newName || '').trim().replace(/\\/g, '/');
    if (!oldName || !newName || oldName.includes('..') || newName.includes('..') || path.isAbsolute(newName)) {
      return res.status(400).json({ error: 'Valid relative oldName and newName are required.' });
    }
    if (!store.state.workspaceFiles[oldName]) {
      return res.status(404).json({ error: `File not found: ${oldName}` });
    }
    if (store.state.workspaceFiles[newName]) {
      return res.status(409).json({ error: `Destination already exists: ${newName}` });
    }
    store.state.workspaceFiles[newName] = store.state.workspaceFiles[oldName];
    delete store.state.workspaceFiles[oldName];
    store.save();
    res.json({ ok: true, oldName, newName, files: store.state.workspaceFiles });
  });

  app.delete('/api/workspace/files', requireAuth, (req, res) => {
    const name = String(req.query.name || req.body?.name || '').trim();
    if (!name || !store.state.workspaceFiles[name]) {
      return res.status(404).json({ error: 'File not found.' });
    }
    delete store.state.workspaceFiles[name];
    store.save();
    res.json({ ok: true, deleted: name, files: store.state.workspaceFiles });
  });

  // --- Solidity Compiler & Versions ---
  const nodeModulesDir = path.join(env.root, 'node_modules');
  app.get('/api/compiler/versions', (_req, res) => {
    const installed = getInstalledSolcVersion();
    res.json({
      active: installed,
      installed: [installed]
    });
  });

  app.post('/api/compile', (req, res) => {
    try {
      const requested = req.body?.solcVersion;
      const installed = getInstalledSolcVersion();
      if (requested && requested !== installed && !installed.startsWith(String(requested))) {
        return res.status(400).json({
          error: `Requested compiler ${requested} is not installed locally. Installed version: ${installed}.`,
          version: installed,
          diagnostics: []
        });
      }
      const result = compileSolidity({
        source: req.body?.source,
        files: req.body?.files,
        entryFile: req.body?.entryFile || 'NOVA.sol',
        contractName: req.body?.contractName,
        optimizerRuns: req.body?.optimizerRuns ?? 200,
        nodeModulesDir
      });
      if (!result.ok) {
        logger.warn('compiler', `Compilation failed: ${result.error}`);
        return res.status(result.status).json({
          diagnostics: result.diagnostics,
          version: result.version,
          error: result.error
        });
      }
      logger.success('compiler', `Compiled ${result.artifact.contractName} (${result.artifact.byteSize} bytes) with solc ${result.version}.`);
      return res.json({
        diagnostics: result.diagnostics,
        version: result.version,
        artifact: result.artifact,
        artifacts: result.artifacts
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Compiler service error.';
      logger.error('compiler', msg);
      return res.status(500).json({ error: msg, version: getInstalledSolcVersion() });
    }
  });

  // --- Risk & Scanner Config ---
  app.get('/api/config', (_req, res) => {
    res.json({
      riskConfig: store.state.riskConfig,
      monitoredPairs: store.state.monitoredPairs
    });
  });

  app.put('/api/config', requireAuth, (req, res) => {
    const { riskConfig, monitoredPairs } = req.body || {};
    try {
      if (riskConfig && typeof riskConfig === 'object') {
        store.state.riskConfig = sanitizeRiskConfig(riskConfig, store.state.riskConfig);
      }
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid riskConfig.' });
    }
    if (Array.isArray(monitoredPairs)) {
      store.state.monitoredPairs = monitoredPairs;
    }
    store.save();
    logger.info('config', 'Risk/scanner configuration updated.');
    broadcast('config', { riskConfig: store.state.riskConfig, monitoredPairs: store.state.monitoredPairs });
    res.json({ ok: true, riskConfig: store.state.riskConfig, monitoredPairs: store.state.monitoredPairs });
  });

  // --- Scanner Controls ---
  app.get('/api/scanner/status', (_req, res) => res.json(arbEngine.getStatus()));
  app.post('/api/scanner/start', requireAuth, (_req, res) => {
    try { res.json(arbEngine.start()); }
    catch (err) { res.status(409).json({ error: err instanceof Error ? err.message : 'Cannot start scanner.' }); }
  });
  app.post('/api/scanner/pause', requireAuth, (_req, res) => res.json(arbEngine.pause()));
  app.post('/api/scanner/stop', requireAuth, (_req, res) => res.json(arbEngine.stop()));
  app.post('/api/scanner/emergency-stop', requireAuth, (req, res) => {
    const active = req.body?.active !== undefined ? Boolean(req.body.active) : true;
    res.json(arbEngine.emergencyStop(active));
  });
  app.post('/api/scanner/scan-once', requireAuth, async (_req, res) => {
    const out = await arbEngine.scanOnce();
    res.json({ ok: true, ...out, status: arbEngine.getStatus() });
  });

  // --- Real On-Chain DEX Quotes (2-leg & Multi-hop N-leg) ---
  app.post('/api/quotes', async (req, res) => {
    try {
      const quote = await dexEngine.quoteRoundTrip(req.body || {});
      const gasPriceWei = await dexEngine.getGasPriceWei(
        quote.chainId,
        req.body?.rpcUrl,
        store.state.riskConfig.gasPriceGweiOverride
      );
      const evaluated = buildEvaluatedOpportunity(quote, store.state.riskConfig, gasPriceWei, {
        useFlashLoan: req.body?.useFlashLoan !== false,
        assumeTokenInIsEth: req.body?.assumeTokenInIsEth !== false
      });
      store.recordOpportunity(evaluated);
      broadcast('opportunity', evaluated);
      logger.success('dex', `On-chain quote on chain ${quote.chainId}: gross ${evaluated.grossDelta}, net ${evaluated.estimatedNetProfit}.`);
      res.json(evaluated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'DEX quote failed.';
      logger.error('dex', msg);
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/quotes/multihop', async (req, res) => {
    try {
      const result = await dexEngine.quoteMultiHop(req.body || {});
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Multi-hop quote failed.';
      logger.error('dex', msg);
      res.status(400).json({ error: msg });
    }
  });

  // --- Simulation / Revalidation Pipeline ---
  app.post('/api/simulate', requireAuth, (req, res) => {
    const opp = req.body?.opportunity;
    if (!opp || typeof opp !== 'object') {
      return res.status(400).json({ error: 'Opportunity object is required for simulation.' });
    }
    const chainId = Number(opp.chainId);
    const risk = evaluateOpportunityRisk(opp, store.state.riskConfig, { now: Date.now() });
    const mainnetBlocked = !WRITE_ALLOWED_CHAIN_IDS.has(chainId);

    const record = {
      id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      mode: 'simulation',
      chainId,
      opportunityId: opp.id || null,
      status: risk.passed && !mainnetBlocked ? 'SIMULATED_READY' : 'SIMULATED_BLOCKED',
      txHash: null,
      estimatedNetProfit: opp.estimatedNetProfit || '0',
      realizedProfit: null,
      estimatedGasCostEth: opp.estimatedGasCostEth || '0',
      actualGasCostEth: null,
      flashLoanFee: opp.flashLoanFee || '0',
      riskReasons: mainnetBlocked
        ? [...risk.reasons, `Chain ${chainId} is read-only. Wallet execution is blocked outside Hardhat (31337) and Sepolia (11155111).`]
        : risk.reasons,
      executionPlan: {
        useFlashLoan: Boolean(opp.useFlashLoan),
        tokenIn: opp.tokenIn,
        tokenOut: opp.tokenOut,
        amountInRaw: opp.amountInRaw,
        minOutLegARaw: opp.minOutLegARaw,
        minOutLegBRaw: opp.minOutLegBRaw,
        deadlineUnix: opp.deadlineUnix
      }
    };
    store.recordExecution(record);
    broadcast('execution', record);
    logger.info('simulator', `Simulation ${record.id}: ${record.status}`);
    res.json(record);
  });

  // --- Opportunities, Executions, Deployments, Logs ---
  app.get('/api/opportunities', (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit || 100)));
    res.json({ opportunities: store.state.opportunities.slice(-limit).reverse() });
  });
  app.delete('/api/opportunities', requireAuth, (_req, res) => {
    store.state.opportunities = [];
    store.save();
    res.json({ ok: true });
  });

  app.get('/api/executions', (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit || 100)));
    res.json({ executions: store.state.executions.slice(-limit).reverse() });
  });
  app.post('/api/executions', requireAuth, (req, res) => {
    const item = {
      id: `exec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...req.body
    };
    if (Number(item.chainId) === 1 && item.mode === 'live') {
      return res.status(403).json({ error: 'Live execution records on Ethereum Mainnet are blocked by safety policy.' });
    }
    store.recordExecution(item);
    broadcast('execution', item);
    res.json({ ok: true, execution: item });
  });

  app.get('/api/deployments', (_req, res) => {
    res.json({ deployments: [...store.state.deployments].reverse() });
  });
  app.post('/api/deployments', requireAuth, (req, res) => {
    const { contractName, address, chainId, txHash, abi } = req.body || {};
    if (!contractName || !address || !chainId) {
      return res.status(400).json({ error: 'contractName, address, and chainId are required.' });
    }
    const dep = {
      id: `dep-${Date.now()}`,
      timestamp: new Date().toISOString(),
      contractName,
      address,
      chainId: Number(chainId),
      txHash: txHash || null,
      abi: Array.isArray(abi) ? abi : []
    };
    store.recordDeployment(dep);
    logger.success('deploy', `Recorded ${contractName} at ${address} on chain ${chainId}.`);
    broadcast('deployment', dep);
    res.json({ ok: true, deployment: dep });
  });

  app.get('/api/logs', (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit || 150)));
    res.json({ logs: logger.getRecent(limit) });
  });

  const dist = path.join(env.root, 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    wsClients.add(ws);
    ws.send(JSON.stringify({ event: 'connected', data: { scanner: arbEngine.getStatus() } }));
    ws.on('close', () => wsClients.delete(ws));
  });

  const shutdown = () => {
    arbEngine.stop();
    store.save();
    for (const ws of wsClients) {
      try { ws.close(); } catch { /* ignore */ }
    }
    wss.close();
    server.close();
  };

  return { app, server, wss, store, logger, arbEngine, dexEngine, env, shutdown };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  const instance = createNovaServer();
  instance.server.listen(instance.env.port, instance.env.host, () => {
    process.stdout.write(`NOVA DeFi Lab API v3.1 listening on http://${instance.env.host}:${instance.env.port} (solc ${getInstalledSolcVersion()})\n`);
  });

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      process.stdout.write(`\nReceived ${sig}, shutting down gracefully...\n`);
      instance.shutdown();
      process.exit(0);
    });
  }
}
