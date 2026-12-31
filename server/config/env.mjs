import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function intEnv(key, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`Invalid integer environment variable ${key}=${raw} (expected ${min}..${max})`);
  }
  return n;
}

export function loadEnv() {
  const port = intEnv('PORT', 3001, 1, 65535);
  const host = process.env.HOST || '127.0.0.1';
  const nodeEnv = process.env.NODE_ENV || 'development';
  const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:3001')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  return {
    root,
    port,
    host,
    nodeEnv,
    dataDir,
    allowedOrigins,
    defaultChainId: intEnv('DEFAULT_CHAIN_ID', 31337, 1, 999999999),
    rpcUrls: {
      31337: process.env.HARDHAT_RPC_URL || 'http://127.0.0.1:8545',
      11155111: process.env.SEPOLIA_RPC_URL || '',
      1: process.env.MAINNET_RPC_URL || ''
    },
    apiAuthToken: process.env.API_AUTH_TOKEN || '',
    scanIntervalMs: intEnv('SCAN_INTERVAL_MS', 15000, 3000, 3600000),
    staleQuoteTtlMs: intEnv('STALE_QUOTE_TTL_MS', 30000, 1000, 600000),
    rpcTimeoutMs: intEnv('RPC_TIMEOUT_MS', 8000, 1000, 60000),
    rpcMaxRetries: intEnv('RPC_MAX_RETRIES', 2, 0, 5),
    maxLogEntries: intEnv('MAX_LOG_ENTRIES', 500, 50, 5000),
    rateLimitWindowMs: intEnv('RATE_LIMIT_WINDOW_MS', 60000, 1000, 3600000),
    rateLimitMaxRequests: intEnv('RATE_LIMIT_MAX_REQUESTS', 120, 10, 10000),
    allowMainnetExecution: false // Hard safety lock: automated mainnet execution is disabled
  };
}
