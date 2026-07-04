/**
 * @file background/utils.ts
 * Background Service Worker — Utility functions
 * Các hàm tiện ích dùng chung trong background service worker.
 */

/**
 * Promise-based delay — tạm dừng execution trong khoảng thời gian chỉ định.
 * @param ms - Số milliseconds cần chờ
 * @returns Promise resolve sau khi hết thời gian
 */
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Random delay 5-20 giây — dùng trước khi giải captcha
 * để tránh bị detect là bot (tạo khoảng trễ tự nhiên).
 * @returns Promise resolve sau khoảng 5000-20000ms
 */
export const randomSleep = (): Promise<void> =>
  sleep(Math.floor(Math.random() * (20000 - 5000 + 1)) + 5000);

/**
 * Lấy timestamp hiện tại (epoch milliseconds).
 * @returns Epoch timestamp tính bằng ms
 */
export const getTimestamp = (): number => Date.now();
