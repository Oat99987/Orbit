/**
 * Minimal structured logger. Levels: debug < info < warn < error.
 * Everything goes to stdout/stderr so Docker captures it.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[process.env.LOG_LEVEL] ?? LEVELS.info;

function emit(level, scope, message, extra) {
  if (LEVELS[level] < threshold) return;
  const line = {
    t: new Date().toISOString(),
    level,
    scope,
    msg: message,
  };
  if (extra !== undefined) {
    line.extra = extra instanceof Error ? { message: extra.message, stack: extra.stack } : extra;
  }
  const out = JSON.stringify(line);
  if (level === 'error') console.error(out);
  else if (level === 'warn') console.warn(out);
  else console.log(out);
}

export function createLogger(scope = 'orbit') {
  return {
    debug: (msg, extra) => emit('debug', scope, msg, extra),
    info: (msg, extra) => emit('info', scope, msg, extra),
    warn: (msg, extra) => emit('warn', scope, msg, extra),
    error: (msg, extra) => emit('error', scope, msg, extra),
    child: (sub) => createLogger(`${scope}:${sub}`),
  };
}

export const logger = createLogger('orbit');
