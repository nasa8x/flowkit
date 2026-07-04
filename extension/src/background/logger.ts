// Request logging — tracks recent API requests (max 100 entries) for UI display
import type { RequestLogEntry } from '../types';
import { broadcast, state } from './state';

export function logRequest(id: string, type: string, url: string, body?: Record<string, unknown> | null) {
  const entry: RequestLogEntry = {
    id, type, url,
    time: new Date().toISOString(),
    status: 'processing',
    payloadSummary: body ? JSON.stringify(body, null, 2) : null,
  };
  state.logs.unshift(entry);
  if (state.logs.length > 100) state.logs.pop();
  chrome.storage.local.set({ logs: state.logs }).then(() => console.log('[Flowkit] Saved logs:', state.logs.length)).catch((e) => console.error('[Flowkit] Save logs error:', e));
  broadcast('REQUEST_LOG_UPDATE', { log: state.logs });
}

export function updateLog(id: string, updates: Partial<RequestLogEntry>) {
  const entry = state.logs.find((e) => e.id === id);
  if (entry) {
    Object.assign(entry, updates);
    chrome.storage.local.set({ logs: state.logs }).then(() => console.log('[Flowkit] Updated logs:', state.logs.length)).catch((e) => console.error('[Flowkit] Update logs error:', e));
    broadcast('REQUEST_LOG_UPDATE', { log: state.logs });
  }
}
