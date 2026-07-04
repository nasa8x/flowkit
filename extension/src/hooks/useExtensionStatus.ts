/**
 * @file useExtensionStatus.ts
 * Hook theo dõi trạng thái extension từ background service worker.
 */

import { useState, useEffect, useCallback } from 'react';
import type { StatusResponse } from '../types';
import { useAppStore } from '../store';

/**
 * Hook theo dõi trạng thái extension từ background service worker.
 * - Gửi 'STATUS' message khi mount
 * - Lắng nghe 'STATUS_PUSH' broadcasts từ background
 * - Cập nhật Zustand store với connection state mới nhất
 */
export function useExtensionStatus() {
  const [isLoading, setIsLoading] = useState(true);
  const setConnectionStatus = useAppStore((s) => s.setConnectionStatus);
  const connection = useAppStore((s) => s.connection);

  const fetchStatus = useCallback(async () => {
    if (!chrome?.runtime?.sendMessage) return;
    try {
      const status = (await chrome.runtime.sendMessage({
        type: 'STATUS',
      })) as StatusResponse;
      if (status) setConnectionStatus(status);
    } catch (e) {
      console.warn('[useExtensionStatus] Failed to fetch status:', e);
    } finally {
      setIsLoading(false);
    }
  }, [setConnectionStatus]);

  useEffect(() => {
    fetchStatus();
    const listener = (msg: { type: string }) => {
      if (msg.type === 'STATUS_PUSH') fetchStatus();
    };
    chrome?.runtime?.onMessage?.addListener(listener);
    return () => chrome?.runtime?.onMessage?.removeListener(listener);
  }, [fetchStatus]);

  return { connection, isLoading, refresh: fetchStatus };
}
