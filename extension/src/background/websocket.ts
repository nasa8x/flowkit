// WebSocket connection to agent server — handles message routing and response delivery
import type { AgentMessage } from '../types';
import { AGENT_WS_URL, CALLBACK_URL } from '../helper/const';
import { state, setStatus, broadcast } from './state';
import { commandHandlers } from './api-handlers';
import { fetchAndPushUserInfo } from './token';

/** Send response to agent — prefer HTTP callback, fallback to WebSocket */
export function sendWebSocketMessage(msg: Record<string, unknown>) {
  if (msg.id) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (state.callbackSecret) headers['x-callback-secret'] = state.callbackSecret;
    fetch(CALLBACK_URL, { method: 'POST', headers, body: JSON.stringify(msg) }).catch(() => {
      if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(msg));
    });
    return;
  }
  if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(msg));
}

/** Connect to agent server — auto-reconnect on close unless manually disconnected */
export function connectWebSocket() {
  if (state.manualDisconnect) return;
  if (state.ws?.readyState === WebSocket.OPEN || state.ws?.readyState === WebSocket.CONNECTING) return;

  console.log('[Flowkit] Connecting to agent server...');
  const ws = new WebSocket(AGENT_WS_URL);
  state.ws = ws;

  ws.onopen = () => {
    console.log('[Flowkit] Connected to agent server');
    setStatus('idle');

    // Kiểm tra trạng thái cooldown trước khi gửi lệnh
    chrome.storage.local.get(['cooldown'], (result) => {
      const cooldown = result.cooldown;
      if (cooldown?.resumeAt && cooldown.resumeAt > Date.now()) {
        console.log(`[Flowkit] Reconnected but still in cooldown. Sending PAUSE...`);
        sendWebSocketMessage({ type: 'PAUSE', payload: cooldown });
      } else {
        // Gửi READY để server resume queue
        sendWebSocketMessage({ type: 'READY' });
      }
    });
    if (state.token?.value) {
      fetchAndPushUserInfo(state.token.value);
    }
  };

  ws.onmessage = async (event: MessageEvent) => {
    let msg: AgentMessage;
    try { msg = JSON.parse(event.data as string) as AgentMessage; }
    catch { console.warn('[Flowkit] Invalid message from agent:', event.data); return; }

    console.log(`[Flowkit] Received command: ${msg.type}`, msg.id || '');

    // Special commands
    if (msg.type === 'get_status') {
      const m = state.metrics;
      sendWebSocketMessage({ id: msg.id, type: 'get_status', status: 200, data: {
        connected: state.ws?.readyState === WebSocket.OPEN,
        hasToken: state.token !== null,
        manualDisconnect: state.manualDisconnect,
        tokenAge: state.token?.at ? Date.now() - state.token.at : null,
        metrics: m, status: state.status,
      }});
      return;
    }
    if (msg.type === 'callback_secret') {
      if (msg.secret) { state.callbackSecret = msg.secret as string; console.log('[Flowkit] Callback secret updated'); }
      return;
    }
    if (msg.type === 'pong') return;

    // Route to command handler
    const handler = commandHandlers[msg.type];
    if (handler) {
      try { await handler(msg); }
      catch (e) {
        const error = (e as Error).message || 'HANDLER_ERROR';
        console.error(`[Flowkit] Handler error for ${msg.type}:`, error);
        sendWebSocketMessage({ id: msg.id, type: msg.type, status: 500, error });
      }
    } else {
      console.warn(`[Flowkit] Unknown command type: ${msg.type}`);
      sendWebSocketMessage({ id: msg.id, type: msg.type, status: 400, error: `Unknown command: ${msg.type}` });
    }
  };

  ws.onclose = () => {
    console.log('[Flowkit] Disconnected from agent server');
    setStatus('off');
    state.ws = null;
    if (!state.manualDisconnect) setTimeout(connectWebSocket, 5000);
  };

  ws.onerror = (event) => console.error('[Flowkit] WebSocket error:', event);
}
