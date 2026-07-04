// Cooldown — pause extension after too many consecutive requests to avoid rate limits
import type { ICooldown } from "../types";
import { state } from "./state";
import { sendWebSocketMessage } from "./websocket";

let activeCooldownTimer: ReturnType<typeof setTimeout> | null = null;

/** Pause extension for N minutes, then auto-reconnect */
export function pauseForCooldown(
  minutes: number,
  reason: string,
  onReconnect?: (() => void) | null,
) {
  const resumeAt = Date.now() + minutes * 60 * 1000;
  console.log(`[Flowkit] ${reason}. Cooldown for ${minutes} minutes...`);

  state.cooldown.resumeAt = resumeAt;
  state.cooldown.reason = reason;

  chrome.storage.local.set({ cooldown: state.cooldown });

  sendWebSocketMessage({ type: "PAUSE", payload: { resumeAt, reason } });

  if (activeCooldownTimer) clearTimeout(activeCooldownTimer);
  activeCooldownTimer = setTimeout(
    () => {
      activeCooldownTimer = null;
      console.log(`[Flowkit] Cooldown finished (${reason}). Resuming...`);
      delete state.cooldown.resumeAt;
      delete state.cooldown.reason;
      chrome.storage.local.set({ cooldown: state.cooldown });

      if (typeof onReconnect === "function") onReconnect();

      sendWebSocketMessage({ type: "RESUME" });
    },
    minutes * 60 * 1000,
  );
}

export function restoreCooldownState() {
  const { resumeAt, reason } = state.cooldown;
  if (!resumeAt) return;

  const remainingMs = resumeAt - Date.now();
  if (remainingMs > 0) {
    console.log(`[Flowkit] Restoring cooldown timeout for ${remainingMs}ms...`);
    if (activeCooldownTimer) clearTimeout(activeCooldownTimer);
    activeCooldownTimer = setTimeout(() => {
      activeCooldownTimer = null;
      console.log(`[Flowkit] Restored cooldown finished. Resuming...`);
      delete state.cooldown.resumeAt;
      delete state.cooldown.reason;
      chrome.storage.local.set({ cooldown: state.cooldown });
      sendWebSocketMessage({ type: "RESUME" });
    }, remainingMs);
  } else {
    // Cooldown expired while extension was off
    console.log(`[Flowkit] Restored cooldown already expired. Clearing...`);
    delete state.cooldown.resumeAt;
    delete state.cooldown.reason;
    chrome.storage.local.set({ cooldown: state.cooldown });
  }
}

export function resetCooldown() {
  if (activeCooldownTimer) {
    clearTimeout(activeCooldownTimer);
    activeCooldownTimer = null;
  }
  console.log(`[Flowkit] Cooldown manually reset. Resuming...`);
  state.cooldown = { count: 0, time: null, level: 1 };
  chrome.storage.local.set({ cooldown: state.cooldown });
  sendWebSocketMessage({ type: "RESUME" });
}

/** Track consecutive requests — every 15 requests triggers progressive pause */
export function checkCooldownLimit() {
  const now = Date.now();
  const prevCooldown = state.cooldown;
  const level = prevCooldown.level || 1;
  const prevTime = prevCooldown.time || 0;

  // Thời gian nghỉ của lần cooldown trước đó
  const lastCooldownDurationMs = level * 3 * 60 * 1000;

  // Nếu nhàn rỗi quá lâu (cooldown xong mà 30 phút sau vẫn không có request nào) thì reset toàn bộ
  const isTrueIdle =
    prevTime > 0 && now - prevTime > lastCooldownDurationMs + 15 * 60 * 1000;

  const newCooldown: ICooldown = isTrueIdle
    ? { count: 1, time: now, level: 1 }
    : { count: (prevCooldown.count || 0) + 1, time: now, level };

  state.cooldown = newCooldown;

  if (newCooldown.count >= 15) {
    const calculatedMinutes = newCooldown.level * 3;
    // Thời gian nghỉ = level * 3 phút (Tối đa 15 phút)
    const pauseMinutes = Math.min(calculatedMinutes, 15);
    setTimeout(
      () =>
        pauseForCooldown(
          pauseMinutes,
          `Reached 15 requests, level ${newCooldown.level}`,
        ),
      2000,
    );

    // Reset count về 0 cho chu kỳ 15 tiếp theo
    newCooldown.count = 0;

    // Nếu thời gian nghỉ đạt mức tối đa 15 phút, reset level lại từ đầu cho chu kỳ sau
    if (calculatedMinutes >= 15) {
      newCooldown.level = 1;
    } else {
      newCooldown.level += 1;
    }
  }

  chrome.storage.local.set({ cooldown: newCooldown });
}
