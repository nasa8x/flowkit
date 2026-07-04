// Token capture, refresh, and user info sync
import { API } from "../helper/const";
import { broadcast, state } from "./state";
import { sendWebSocketMessage } from "./websocket";

/** Fetch user info + credits in parallel, then sync to agent server via WS */
export async function fetchAndPushUserInfo(token: string) {
  try {
    const [userResp, creditResp] = await Promise.all([
      fetch(API.USER_INFO, {
        headers: { authorization: `Bearer ${token}` },
      }).catch(() => null),
      fetch(API.CREDITS, {
        headers: {
          authorization: `Bearer ${token}`,
          origin: "https://labs.google",
          referer: "https://labs.google/",
        },
      }).catch(() => null),
    ]);

    let info: Record<string, unknown> = {};
    if (userResp?.ok) info = (await userResp.json()) as Record<string, unknown>;
    if (creditResp?.ok)
      info = {
        ...info,
        ...((await creditResp.json()) as Record<string, unknown>),
      };

    state.userInfo = info;
    if (typeof info.userPaygateTier === "string")
      state.paygateTier = info.userPaygateTier;
    if (typeof info.credits === "number") state.credits = info.credits;

    if (state.ws?.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: "user_info", userInfo: info }));
    }
  } catch (e) {
    console.warn("[Flowkit] Info sync failed:", (e as Error)?.message);
  }
}

/** Reload all Google Labs tabs to re-capture auth token */
export function reloadGoogleLabsTabs() {
  chrome.tabs.query(
    {
      url: [
        "https://labs.google/fx/tools/*",
        "https://labs.google/fx/*/tools/*",
      ],
    },
    (tabs) => {
      for (const tab of tabs) if (tab.id != null) chrome.tabs.reload(tab.id);
    },
  );
}

export function captureToken(headers: chrome.webRequest.HttpHeader[]) {
  const authValue = headers.find(
    (h) => h.name.toLowerCase() === "authorization",
  )?.value;
  if (!authValue?.startsWith("Bearer ya29.")) return;

  const tokenStr = authValue.split(" ")[1];

  if (!tokenStr || tokenStr === state.token?.value) return;

  const isNew = tokenStr !== state.token?.value;

  // Luôn cập nhật timestamp chứng tỏ token vẫn đang sống tại thời điểm này
  state.token = { value: tokenStr, at: Date.now() };
  chrome.storage.local.set({ token: state.token });

  broadcast("STATUS_PUSH");

  if (isNew) {
    sendWebSocketMessage({ type: "READY" });
    fetchAndPushUserInfo(tokenStr);
  }
}
