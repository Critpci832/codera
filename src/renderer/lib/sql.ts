// Main-thread client for the SQL worker with per-request timeouts.
import SqlWorker from './sql.worker.ts?worker';
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; timer: number }>();
function w() {
  if (!worker) {
    worker = new SqlWorker();
    worker.onmessage = (e) => { const p = pending.get(e.data.id); if (p) { clearTimeout(p.timer); pending.delete(e.data.id); p.resolve(e.data); } };
  }
  return worker;
}
export function sqlCall(msg: Record<string, unknown>, timeoutMs = 6000): Promise<any> {
  const id = ++seq;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      // Runaway query: kill the worker (and its in-memory sessions) and report.
      pending.delete(id);
      worker?.terminate(); worker = null;
      for (const [, p] of pending) { clearTimeout(p.timer); p.resolve({ ok: false, error: 'Stopped' }); }
      pending.clear();
      resolve({ ok: false, timedOut: true, error: `The query ran for more than ${timeoutMs / 1000}s and was stopped. The database was reset.` });
    }, timeoutMs);
    pending.set(id, { resolve, timer });
    w().postMessage({ id, ...msg });
  });
}
