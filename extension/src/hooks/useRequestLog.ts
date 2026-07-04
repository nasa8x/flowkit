/**
 * @file useRequestLog.ts
 * Hook theo dõi request log từ background service worker.
 */

import { useState, useEffect, useCallback } from 'react';
import type { RequestLogEntry } from '../types';
import { useAppStore } from '../store';

/**
 * Hook theo dõi request log từ background service worker.
 * - Gửi 'REQUEST_LOG' message khi mount
 * - Lắng nghe 'REQUEST_LOG_UPDATE' broadcasts
 */
export function useRequestLog() {
  const [isLoading, setIsLoading] = useState(true);
  const setRequestLog = useAppStore((s) => s.setRequestLog);
  const logs = useAppStore((s) => s.connection.logs);

  const fetchLog = useCallback(async () => {
    if (!chrome?.runtime?.sendMessage) return;
    try {
      const response = (await chrome.runtime.sendMessage({
        type: 'REQUEST_LOG',
      })) as { log: RequestLogEntry[] };
      if (response?.log) setRequestLog(response.log);
    } catch (e) {
      console.warn('[useRequestLog] Failed to fetch log:', e);
    } finally {
      setIsLoading(false);
    }
  }, [setRequestLog]);

  useEffect(() => {
    fetchLog();
    const listener = (msg: { type: string; log?: RequestLogEntry[] }) => {
      if (msg.type === 'REQUEST_LOG_UPDATE' && msg.log) {
        setRequestLog(msg.log);
      }
    };
    chrome?.runtime?.onMessage?.addListener(listener);
    return () => chrome?.runtime?.onMessage?.removeListener(listener);
  }, [fetchLog, setRequestLog]);

  return { entries: logs, isLoading, refresh: fetchLog };
}
