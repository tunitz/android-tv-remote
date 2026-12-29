export type LogLevel = "debug" | "info" | "warn" | "error"

export interface LogEntry {
  ts: string
  level: LogLevel
  scope: string
  msg: string
  data?: Record<string, unknown>
}

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
}

const MAX_BUFFER_ENTRIES = 500
const SENSITIVE_KEY_RE = /^(key|cert|secret|password|pin|token)$/i

const ringBuffer: LogEntry[] = []

export function getLogLevel(): LogLevel {
  const envLevel = process.env.LOG_LEVEL?.trim().toLowerCase()
  if (
    envLevel === "debug" ||
    envLevel === "info" ||
    envLevel === "warn" ||
    envLevel === "error"
  ) {
    return envLevel
  }
  if (process.env.ATV_DEBUG === "1") {
    return "debug"
  }
  return "info"
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value
  if (value instanceof Error) {
    const err = value as NodeJS.ErrnoException
    return {
      name: err.name,
      message: err.message,
      ...(err.code ? { code: err.code } : {}),
    }
  }
  if (depth >= 4) return "[truncated]"
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1))
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue
      out[k] = SENSITIVE_KEY_RE.test(k) ? "[redacted]" : sanitizeValue(v, depth + 1)
    }
    return out
  }
  return value
}

function sanitizeData(data?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!data) return undefined
  const cleaned = sanitizeValue(data) as Record<string, unknown>
  return Object.keys(cleaned).length > 0 ? cleaned : undefined
}

function formatLine(entry: LogEntry): string {
  if (process.env.LOG_FORMAT === "json") {
    return JSON.stringify(entry)
  }
  const levelTag = entry.level.toUpperCase().padEnd(5, " ")
  const suffix = entry.data ? ` ${JSON.stringify(entry.data)}` : ""
  return `${entry.ts} ${levelTag} [${entry.scope}] ${entry.msg}${suffix}`
}

function emit(
  level: LogLevel,
  scope: string,
  msg: string,
  data?: Record<string, unknown>,
  forceConsole = false
): void {
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    scope,
    msg,
    data: sanitizeData(data),
  }

  ringBuffer.push(entry)
  if (ringBuffer.length > MAX_BUFFER_ENTRIES) {
    ringBuffer.splice(0, ringBuffer.length - MAX_BUFFER_ENTRIES)
  }

  const configuredRank = LEVEL_RANK[getLogLevel()]
  if (!forceConsole && LEVEL_RANK[level] < configuredRank) {
    return
  }

  const line = formatLine(entry)
  if (level === "error") {
    console.error(line)
  } else if (level === "warn") {
    console.warn(line)
  } else {
    console.log(line)
  }
}

export interface Logger {
  debug(msg: string, data?: Record<string, unknown>): void
  info(msg: string, data?: Record<string, unknown>): void
  warn(msg: string, data?: Record<string, unknown>): void
  error(msg: string, data?: Record<string, unknown>): void
}

export function createLogger(scope: string, options?: { forceDebug?: boolean }): Logger {
  const forceDebug = Boolean(options?.forceDebug)
  return {
    debug: (msg, data) => emit("debug", scope, msg, data, forceDebug),
    info: (msg, data) => emit("info", scope, msg, data),
    warn: (msg, data) => emit("warn", scope, msg, data),
    error: (msg, data) => emit("error", scope, msg, data),
  }
}

export function getRecentLogs(options?: {
  limit?: number
  level?: LogLevel
  scope?: string
}): LogEntry[] {
  const minRank = options?.level ? LEVEL_RANK[options.level] : LEVEL_RANK.debug
  const scopeFilter = options?.scope?.trim().toLowerCase()
  const limit = Math.min(Math.max(options?.limit ?? 200, 1), MAX_BUFFER_ENTRIES)

  const filtered = ringBuffer.filter((entry) => {
    if (LEVEL_RANK[entry.level] < minRank) return false
    if (scopeFilter && !entry.scope.toLowerCase().includes(scopeFilter)) return false
    return true
  })

  return filtered.slice(-limit)
}
