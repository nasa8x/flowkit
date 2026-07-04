import type { CaptchaResultDetail, GetCaptchaDetail, TrpcMediaUrlsDetail } from './types';

declare global {
    interface Window {
        grecaptcha: {
            enterprise: {
                execute: (siteKey: string, options: { action: string }) => Promise<string>;
                ready: (callback: () => void) => void;
            };
        };
    }
}

const SITE_KEY = '6LdsFiUsAAAAAIjVDZcuLhaHiDn5nnHVXVRQGeMV';
const TRPC_URL_PATTERN = '/fx/api/trpc/';
const MEDIA_URL_PATTERN = 'storage.googleapis.com/ai-sandbox-videofx/';
const GRECAPTCHA_TIMEOUT = 25_000;
const GRECAPTCHA_CHECK_INTERVAL = 250;

// Monkey-patch fetch để intercept TRPC responses chứa signed media URLs
const _originalFetch: typeof window.fetch = window.fetch;

window.fetch = async function (
    this: typeof globalThis,
    ...args: Parameters<typeof fetch>
): ReturnType<typeof fetch> {
    const response = await _originalFetch.apply(this, args);
    try {
        const input = args[0];
        const url =
            typeof input === 'string' ? input
            : input instanceof URL ? input.href
            : (input as Request)?.url || '';

        if (url.includes(TRPC_URL_PATTERN) && response.ok) {
            const clone = response.clone();
            clone.text().then((text: string) => {
                if (text.includes(MEDIA_URL_PATTERN)) {
                    const detail: TrpcMediaUrlsDetail = { url, body: text };
                    window.dispatchEvent(new CustomEvent('TRPC_MEDIA_URLS', { detail }));
                }
            }).catch(() => {});
        }
    } catch { /* không break fetch gốc */ }
    return response;
};

// Captcha handler — nhận từ content.ts, thực thi reCAPTCHA Enterprise
window.addEventListener('GET_CAPTCHA', async (e: Event): Promise<void> => {
    const { requestId, pageAction } = (e as CustomEvent<GetCaptchaDetail>).detail;
    try {
        await waitForGrecaptcha();
        const token = await window.grecaptcha.enterprise.execute(SITE_KEY, { action: pageAction });
        const detail: CaptchaResultDetail = { requestId, token };
        window.dispatchEvent(new CustomEvent('CAPTCHA_RESULT', { detail }));
    } catch (err: unknown) {
        const error = err instanceof Error ? err.message : String(err);
        const detail: CaptchaResultDetail = { requestId, error };
        window.dispatchEvent(new CustomEvent('CAPTCHA_RESULT', { detail }));
    }
});

// Đợi grecaptcha.enterprise sẵn sàng, inject script nếu cần
function waitForGrecaptcha(timeout = GRECAPTCHA_TIMEOUT): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        if (!window.grecaptcha?.enterprise && !document.querySelector('script[src*="recaptcha/enterprise.js"]')) {
            const script = document.createElement('script');
            script.src = `https://www.google.com/recaptcha/enterprise.js?render=${SITE_KEY}`;
            script.async = true;
            script.defer = true;
            document.head.appendChild(script);
        }

        const start = Date.now();
        const check = (): void => {
            if (window.grecaptcha?.enterprise?.execute) {
                window.grecaptcha.enterprise.ready(() => resolve());
                return;
            }
            if (Date.now() - start > timeout) {
                reject(new Error('grecaptcha not available after injection wait.'));
                return;
            }
            setTimeout(check, GRECAPTCHA_CHECK_INTERVAL);
        };
        check();
    });
}
