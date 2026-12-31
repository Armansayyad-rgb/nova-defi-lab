const SECRET_PATTERNS = [
  /(private[_-]?key|secret|api[_-]?key|token|password|mnemonic|seed)\s*[:=]\s*["']?[^\s"',}]+/gi,
  /\b0x[a-fA-F0-9]{64}\b/g
];

export function redactSecrets(input) {
  const str = typeof input === 'string' ? input : JSON.stringify(input);
  if (!str) return '';
  let out = str;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, '[REDACTED]');
  }
  return out;
}

export class StructuredLogger {
  constructor(maxEntries = 500, onLog = null) {
    this.maxEntries = maxEntries;
    this.onLog = onLog;
    this.entries = [];
  }

  hydrate(entries = []) {
    if (Array.isArray(entries)) {
      this.entries = entries.slice(-this.maxEntries);
    }
  }

  log(level, source, message, meta = undefined) {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      level,
      source,
      message: redactSecrets(message),
      ...(meta !== undefined ? { meta: redactSecrets(meta) } : {})
    };
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(-this.maxEntries);
    }
    if (typeof this.onLog === 'function') {
      try { this.onLog(entry); } catch { /* ignore listener errors */ }
    }
    return entry;
  }

  info(source, message, meta) { return this.log('info', source, message, meta); }
  success(source, message, meta) { return this.log('success', source, message, meta); }
  warn(source, message, meta) { return this.log('warning', source, message, meta); }
  error(source, message, meta) { return this.log('error', source, message, meta); }

  getRecent(limit = 100) {
    return this.entries.slice(-Math.max(1, Math.min(limit, this.maxEntries)));
  }

  clear() {
    this.entries = [];
  }
}
