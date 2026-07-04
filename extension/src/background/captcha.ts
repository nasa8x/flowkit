/**
 * @file background/captcha.ts
 * Giải captcha reCAPTCHA Enterprise thông qua content script.
 *
 * Flow:
 * 1. Agent server gửi yêu cầu solve_captcha
 * 2. Background tìm tab Google Labs đang mở
 * 3. Gửi message GET_CAPTCHA tới content script
 * 4. Content script dùng reCAPTCHA Enterprise JS API để lấy token
 * 5. Trả token về cho agent server
 *
 * Nếu content script chưa được inject (tab mới mở),
 * sẽ tự động inject rồi retry.
 */

import type { CaptchaResult } from '../types';
import { sleep } from './utils';

/**
 * Gửi yêu cầu giải captcha tới một tab cụ thể.
 * Nếu content script chưa được inject, tự động inject rồi retry.
 *
 * @param tabId - ID của tab Google Labs
 * @param requestId - ID request gốc (để match response)
 * @param pageAction - reCAPTCHA action name
 * @returns Kết quả captcha (token hoặc error)
 */
async function requestCaptchaFromTab(
  tabId: number,
  requestId: string,
  pageAction: string,
): Promise<CaptchaResult> {
  try {
    return await chrome.tabs.sendMessage(tabId, {
      type: 'GET_CAPTCHA',
      requestId,
      pageAction,
    });
  } catch (error) {
    const msg = (error as Error)?.message || '';

    // Content script chưa được inject — inject rồi retry
    if (
      msg.includes('Receiving end does not exist') ||
      msg.includes('Could not establish connection')
    ) {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content.js'],
      });

      // Chờ content script initialize
      await sleep(200);

      return await chrome.tabs.sendMessage(tabId, {
        type: 'GET_CAPTCHA',
        requestId,
        pageAction,
      });
    }

    throw error;
  }
}

/**
 * Giải captcha bằng cách thử tất cả tab Google Labs đang mở.
 * Ưu tiên tab đang active. Nếu một tab thất bại, thử tab tiếp theo.
 * Timeout 30 giây cho mỗi tab.
 *
 * @param requestId - ID request gốc
 * @param captchaAction - reCAPTCHA action name (e.g., 'generate', 'upscale')
 * @returns Kết quả captcha — { token } nếu thành công, { error } nếu thất bại
 */
export async function solveCaptcha(
  requestId: string,
  captchaAction: string,
): Promise<CaptchaResult> {
  const tabs = await chrome.tabs.query({
    url: [
      'https://labs.google/fx/tools/*',
      'https://labs.google/fx/*/tools/*',
    ],
  });

  if (!tabs.length) {
    return { error: 'NO_FLOW_TAB' };
  }

  // Ưu tiên tab đang active (dễ giải captcha hơn)
  tabs.sort((a, b) => (b.active === true ? 1 : 0) - (a.active === true ? 1 : 0));

  let lastError = 'UNKNOWN_ERROR';

  for (const tab of tabs) {
    if (tab.id == null) continue;

    try {
      const result = await Promise.race([
        requestCaptchaFromTab(tab.id, requestId, captchaAction),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('CAPTCHA_TIMEOUT')), 20000),
        ),
      ]);

      if (result && !result.error) {
        return result;
      }

      lastError = result ? (result.error ?? 'EMPTY_RESULT') : 'EMPTY_RESULT';
      if (lastError.includes('CONTENT_TIMEOUT')) {
        await chrome.tabs.reload(tab.id).catch(() => { });
      }
    } catch (e) {
      lastError = (e as Error).message;
      if (lastError.includes('CAPTCHA_TIMEOUT')) {
        await chrome.tabs.reload(tab.id).catch(() => { });
      }
    }
  }

  return { error: `ALL_TABS_FAILED: Last error was ${lastError}` };
}
