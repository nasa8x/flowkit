// Background service worker global state — single exported object replaces getter/setter pattern
import type {
  ICooldown,
  ExtensionMetrics,
  ExtensionState,
  RequestLogEntry,
} from "../types";

export const state = {
  ws: null as WebSocket | null,
  token: null as { value: string; at: number } | null,
  userInfo: null as Record<string, unknown> | null,
  paygateTier: "PAYGATE_TIER_TWO",
  credits: 0,
  callbackSecret: null as string | null,
  status: "off" as ExtensionState,
  manualDisconnect: false,
  captchaErrors: 0,
  logs: [] as RequestLogEntry[],
  metrics: {
    request: 0,
    success: 0,
    failed: 0,
    captcha: 0,
    error: null as string | null,
  } as ExtensionMetrics,
  cooldown: { count: 0, time: null, level: 1 } as ICooldown,
  activeTasks: new Set<string>(),
};

/** Broadcast message to all extension contexts (popup, side panel) */
export const broadcast = (type: string, data: Record<string, unknown> = {}) =>
  chrome.runtime.sendMessage({ type, ...data }).catch(() => { });

/** Update extension state + sync badge icon */
export function setStatus(s: ExtensionState) {
  state.status = s;
  const badges: Record<ExtensionState, string> = {
    idle: "●",
    running: "▶",
    off: "○",
  };
  const colors: Record<ExtensionState, string> = { idle: '#22c55e', running: '#f59e0b', off: '#6b7280' };
  chrome.action.setBadgeText({ text: badges[s] || "" });
  chrome.action.setBadgeBackgroundColor({ color: colors[s] || '#000' });
  broadcast("STATUS_PUSH");
}

/** Track running tasks and auto-manage running/idle status */
export function startTask(taskId: string) {
  state.activeTasks.add(taskId);
  if (state.status !== "running") {
    setStatus("running");
  }
}

export function endTask(taskId: string) {
  state.activeTasks.delete(taskId);
  if (state.activeTasks.size === 0 && state.status === "running") {
    setStatus("idle");
  }
}
