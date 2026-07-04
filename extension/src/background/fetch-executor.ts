// HTTP request executor for Google Flow API — matches original background.js exactly
import { logRequest, updateLog } from './logger';
import { state, startTask, endTask } from './state';
import { solveCaptcha } from './captcha';
import { randomSleep } from './utils';
import { pauseForCooldown, checkCooldownLimit } from './cooldown';
import { sendWebSocketMessage } from './websocket';
import { reloadGoogleLabsTabs } from './token';

/** Build clientContext for Flow API requests */
export const buildContext = (projectId: string) => ({
  projectId,
  tool: 'PINHOLE',
  sessionId: `;${Date.now()}`,
  recaptchaContext: { applicationType: 'RECAPTCHA_APPLICATION_TYPE_WEB', token: '' },
});

/** Generate Sec-CH-UA headers from navigator */
function getClientHints() {
  const ver = navigator.userAgent.match(/Chrome\/(\d+)/)?.[1] || '130';
  const plat = navigator.platform || '';
  return {
    'sec-ch-ua': `"Chromium";v="${ver}", "Google Chrome";v="${ver}", "Not?A_Brand";v="99"`,
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': plat.includes('Win') ? '"Windows"' : plat.includes('Mac') ? '"macOS"' : '"Linux"',
  };
}

/**
 * Core API executor — handles captcha, auth, retry on reCAPTCHA 403.
 * Matches original execFetch from background.js (lines 299-413).
 *
 * Flow: solve captcha → inject token into body → send request → handle 403 → update metrics
 */
export async function execFetch(
  msg: { id?: string; type?: string; params?: Record<string, unknown> },
  url: string,
  body: Record<string, unknown> | null,
  captchaAction?: string,
): Promise<void> {
  const { id, params = {} } = msg;
  const taskId = id || `task_${Date.now()}_${Math.random()}`;
  startTask(taskId);
  state.metrics.request++;
  chrome.storage.local.set({ metrics: state.metrics });
  logRequest(id || `auto_${Date.now()}`, msg.type || 'API', url, body);

  try {
    // 1. Solve captcha if required
    let token: string | null = null;
    if (captchaAction) {
      state.metrics.captcha = (state.metrics.captcha || 0) + 1;
      await randomSleep();
      const res = await solveCaptcha(id || '', captchaAction);
      token = res?.token ?? null;
      if (!token) throw new Error(res?.error || 'CAPTCHA_FAILED');
    }

    // 2. Inject captcha token into body.clientContext and body.requests[*].clientContext
    if (token && body) {
      const inject = (obj: Record<string, unknown>) => {
        const ctx = obj?.clientContext as Record<string, unknown> | undefined;
        if (ctx?.recaptchaContext) {
          (ctx.recaptchaContext as Record<string, unknown>).token = token;
        }
      };
      inject(body);
      ((body.requests as Record<string, unknown>[]) || []).forEach(inject);
    }

    // 3. Prepare headers — use params.headers if provided
    const reqHeaders = (params.headers || {}) as Record<string, string>;
    const headers: Record<string, string> = {
      authorization: `Bearer ${state.token?.value}`,
      'content-type': reqHeaders['Content-Type'] || reqHeaders['content-type'] || 'text/plain;charset=UTF-8',
      ...getClientHints(),
      'sec-fetch-site': 'cross-site',
      origin: 'https://labs.google',
      referer: 'https://labs.google/',
    };
    // Merge custom headers (skip content-type dupes)
    for (const [k, v] of Object.entries(reqHeaders)) {
      if (k.toLowerCase() !== 'content-type') headers[k] = v;
    }

    // 4. Send request
    const method = ((params.method as string) || 'POST').toUpperCase();
    const fetchOptions: RequestInit = {
      method,
      headers,
      credentials: 'include' as RequestCredentials,
    };

    if (method !== 'GET' && method !== 'HEAD') {
      fetchOptions.body = JSON.stringify(body);
    }

    const resp = await fetch(url, fetchOptions);

    // 5. Safe JSON parsing
    const text = await resp.text();
    let resData: unknown = text;
    try { resData = JSON.parse(text); } catch { /* keep as text */ }

    // 6. Send response to agent
    sendWebSocketMessage({ id, status: resp.status, data: resData });
    const errorObj = (resData as Record<string, unknown>)?.error || resData;
    updateLog(id || '', {
      status: resp.ok ? 'success' : 'failed',
      httpStatus: resp.status,
      error: !resp.ok ? errorObj : undefined,
    });

    // 7. Auto-reload on reCAPTCHA 403
    if (resp.status === 403 || (resData && typeof resData === 'string' && resData.includes('reCAPTCHA'))) {
      const errorString = typeof resData === 'string' ? resData : JSON.stringify(resData);
      if (errorString.includes('reCAPTCHA') || errorString.includes('Recaptcha') || errorMessage?.includes('reCAPTCHA')) {
        state.captchaErrors++;
        console.warn(`[Flowkit] Detected reCAPTCHA lock. Error count: ${state.captchaErrors}`);
        if (state.captchaErrors >= 2) {
          console.warn('[Flowkit] 2 consecutive reCAPTCHA errors. Pausing 5 min, reload tabs on reconnect.');
          state.captchaErrors = 0;
          pauseForCooldown(5, '2 consecutive reCAPTCHA errors', () => reloadGoogleLabsTabs());
        } else {
          reloadGoogleLabsTabs();
        }
      }
    } else if (resp.ok) {
      state.captchaErrors = 0;
    }

    // 8. Update metrics
    if (captchaAction) {
      state.metrics[resp.ok ? 'success' : 'failed']++;
      if (resp.ok) checkCooldownLimit();
    }
  } catch (error) {
    const errObj = error instanceof Error ? { message: error.message, stack: error.stack, name: error.name } : error;
    sendWebSocketMessage({ id, status: 500, error: (error as Error).message });
    updateLog(id || '', { status: 'failed', error: errObj });
    if (captchaAction) state.metrics.failed++;
  } finally {
    endTask(taskId);
    chrome.storage.local.set({ metrics: state.metrics });
  }
}
