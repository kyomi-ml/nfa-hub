// Небольшое общее состояние процесса: флаги для админ-кнопок и кольцевой лог.
export const runtime = {
  paused: false,
  scanRequested: false,
  logs: [],
  startedAt: Date.now(),
  scanning: false,
  scanStartedAt: null,
  errorStreak: 0,
  lastError: '',
  lastErrorAt: 0,
  lastSuccessAt: 0,
  lastPollAt: 0,
  lastPollAdded: 0,
  lastBurstAt: 0,
};
export function logLine(s) {
  const line = new Date().toISOString().slice(11, 19) + ' ' + String(s ?? '').replace(/\s+$/, '');
  runtime.logs.push(line);
  if (runtime.logs.length > 400) runtime.logs.splice(0, runtime.logs.length - 400);
  console.log(line);
}
