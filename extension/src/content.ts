// Content script — bridge between background.ts and injected.ts (runs in ISOLATED world)
import type { CaptchaRequest, CaptchaResponse, CaptchaResultDetail, TrpcMediaUrlsDetail } from './types';

// Inject injected.js into MAIN world for window.grecaptcha access
(() => {
  const s = document.createElement('script');
  s.src = chrome.runtime.getURL('injected.js');
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
})();

// Captcha: background → content → injected.js → content → background (25s timeout)
chrome.runtime.onMessage.addListener(
  (msg: CaptchaRequest, _sender: chrome.runtime.MessageSender, reply: (r: CaptchaResponse) => void): boolean | undefined => {
    if (msg.type !== 'GET_CAPTCHA') return;
    const { requestId, pageAction } = msg;

    const handler = (e: Event) => {
      const detail = (e as CustomEvent<CaptchaResultDetail>).detail;
      if (detail?.requestId === requestId) {
        window.removeEventListener('CAPTCHA_RESULT', handler);
        clearTimeout(timer);
        reply({ token: detail.token, error: detail.error });
      }
    };
    const timer = setTimeout(() => { window.removeEventListener('CAPTCHA_RESULT', handler); reply({ error: 'CONTENT_TIMEOUT' }); }, 25_000);

    window.addEventListener('CAPTCHA_RESULT', handler);
    window.dispatchEvent(new CustomEvent('GET_CAPTCHA', { detail: { requestId, pageAction } }));
    return true;
  },
);

// Forward signed media URLs from injected.js → background
window.addEventListener('TRPC_MEDIA_URLS', (e: Event) => {
  const { url, body } = (e as CustomEvent<TrpcMediaUrlsDetail>).detail || {};
  if (!body) return;
  chrome.runtime.sendMessage({ type: 'TRPC_MEDIA_URLS', trpcUrl: url, body }).catch(() => {});
});

// Simulate human interaction (mouse, scroll, keypress) every 1-3 min to avoid bot detection
function simulateHuman() {
  document.dispatchEvent(new MouseEvent('mousemove', {
    view: window, bubbles: true, cancelable: true,
    clientX: Math.floor(Math.random() * window.innerWidth),
    clientY: Math.floor(Math.random() * window.innerHeight),
  }));
  window.scrollBy({ top: Math.floor(Math.random() * 100) - 50, behavior: 'smooth' });
  document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Shift', code: 'ShiftLeft' }));
  // Repeat after random 1-3 minute interval
  setTimeout(simulateHuman, Math.floor(Math.random() * 120_001) + 60_000);
}
setTimeout(simulateHuman, 30_000);

// Keep-alive connection — ping background every 20s, reconnect on disconnect
let keepAliveInterval: ReturnType<typeof setInterval>;
function setupKeepAlive() {
  const port = chrome.runtime.connect({ name: 'keep-alive' });
  port.onDisconnect.addListener(() => { clearInterval(keepAliveInterval); setTimeout(setupKeepAlive, 1_000); });
  keepAliveInterval = setInterval(() => port.postMessage({ type: 'PING' }), 20_000);
}
setupKeepAlive();
