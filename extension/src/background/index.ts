// Background service worker entry point — registers all Chrome event listeners
import type {
  ChromeMessage,
  ExtensionMetrics,
  ICooldown,
  RequestLogEntry,
} from "../types";
import { broadcast, setStatus, state } from "./state";
import {
  captureToken,
  fetchAndPushUserInfo,
  reloadGoogleLabsTabs,
} from "./token";
import { connectWebSocket } from "./websocket";
import { restoreCooldownState, resetCooldown } from "./cooldown";

// ── webRequest: Capture token from API headers ──
chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.requestHeaders) captureToken(details.requestHeaders);
    return {};
  },
  { urls: ["https://aisandbox-pa.googleapis.com/*"] },
  ["requestHeaders"],
);

// ── Init: Restore state from storage and connect ──
async function init() {
  console.log("[Flowkit] Initializing background service worker...");
  try {
    const stored = await chrome.storage.local.get([
      "token",
      "metrics",
      "cooldown",
      "logs",
      "requestLog",
    ]);
    if (stored.token)
      state.token = stored.token as { value: string; at: number };
    if (stored.metrics) state.metrics = stored.metrics as ExtensionMetrics;
    if (stored.cooldown) {
      state.cooldown = stored.cooldown as ICooldown;
      restoreCooldownState();
    }

    // Migrate old key if exists
    if (stored.requestLog && !stored.logs) {
      stored.logs = stored.requestLog;
      chrome.storage.local.set({ logs: stored.logs });
      chrome.storage.local.remove("requestLog");
    }

    if (stored.logs) {
      console.log(
        "[Flowkit] Restoring logs from storage:",
        stored.logs.length,
        "entries",
      );
      state.logs = stored.logs as RequestLogEntry[];
      broadcast("REQUEST_LOG_UPDATE", { log: state.logs });
    } else {
      console.log("[Flowkit] No logs found in storage");
    }
    console.log("[Flowkit] State restored from storage");
  } catch (e) {
    console.warn("[Flowkit] Failed to restore state:", (e as Error).message);
  }
  connectWebSocket();
}

// ── Internal message handler (popup/side-panel → background) ──
chrome.runtime.onMessage.addListener(
  (message: ChromeMessage, _sender, sendResponse) => {
    switch (message.type) {
      case "STATUS": {
        const m = state.metrics;
        sendResponse({
          connected: state.ws?.readyState === WebSocket.OPEN,
          hasToken: state.token !== null,
          manualDisconnect: state.manualDisconnect,
          tokenAge: state.token?.at ? Date.now() - state.token.at : null,
          metrics: m,
          status: state.status,
        });
        return true;
      }
      case "DISCONNECT":
        state.manualDisconnect = true;
        state.ws?.close();
        setStatus("off");
        sendResponse({ ok: true });
        return true;
      case "RECONNECT":
        state.manualDisconnect = false;
        connectWebSocket();
        broadcast("STATUS_PUSH");
        sendResponse({ ok: true });
        return true;
      case "REQUEST_LOG":
        sendResponse({ log: state.logs });
        return true;
      case "OPEN_FLOW_TAB":
        chrome.tabs.create({ url: "https://labs.google/fx/tools/flow" });
        sendResponse({ ok: true });
        return true;
      case "REFRESH_TOKEN":
        reloadGoogleLabsTabs();
        sendResponse({ ok: true });
        return true;
      case "CLEAR_LOGS":
        state.logs = [];
        state.metrics = {
          request: 0,
          success: 0,
          failed: 0,
          captcha: 0,
          error: null,
        };
        chrome.storage.local.set({ logs: [], metrics: state.metrics });
        broadcast("REQUEST_LOG_UPDATE", { log: [] });
        broadcast("STATUS_PUSH");
        sendResponse({ ok: true });
        return true;
      case "RESET_COOLDOWN":
        resetCooldown();
        sendResponse({ ok: true });
        return true;
      default:
        return false;
    }
  },
);

// ── Lifecycle ──
chrome.runtime.onInstalled.addListener(() => {
  console.log("[Flowkit] Extension installed/updated");
  init();
});
chrome.runtime.onStartup.addListener(() => {
  console.log("[Flowkit] Browser started");
  init();
});

// Keep-alive port
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "keepAlive") port.onDisconnect.addListener(() => { });
});

// ── Alarms ──
chrome.alarms.create("keepAlive", { periodInMinutes: 0.5 });
chrome.alarms.create("user-info-refresh", { periodInMinutes: 30 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "keepAlive") {
    if (state.ws?.readyState === WebSocket.OPEN)
      state.ws.send(JSON.stringify({ type: "ping" }));
  } else if (alarm.name === "user-info-refresh") {
    if (state.token?.value) fetchAndPushUserInfo(state.token.value);
  }
});

// Heartbeat fallback — 20s interval
setInterval(() => {
  if (state.ws?.readyState === WebSocket.OPEN)
    state.ws.send(JSON.stringify({ type: "heartbeat", timestamp: Date.now() }));
}, 20000);

// Keep system awake + side panel setup
try {
  chrome.power.requestKeepAwake("system");
} catch {
  console.warn("[Flowkit] chrome.power.requestKeepAwake not available");
}
try {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
} catch {
  console.warn("[Flowkit] chrome.sidePanel not available");
}

init();
console.log("[Flowkit] Background service worker loaded");
