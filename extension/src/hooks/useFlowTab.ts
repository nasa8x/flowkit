import { useState, useEffect, useCallback } from 'react';
import { TAB_URL_PATTERN } from '../helper';

export type MatchingTab = chrome.tabs.Tab | null;

// Tìm và theo dõi tab Google Labs Flow. Ưu tiên: active → highlighted → first
export function useFlowTab(pattern: string = TAB_URL_PATTERN) {
  const [tab, setTab] = useState<MatchingTab>(null);
  const [isLoading, setIsLoading] = useState(true);

  const findMatchingTab = useCallback(async (): Promise<MatchingTab> => {
    if (!chrome?.tabs?.query) return null;
    try {
      const tabs = await chrome.tabs.query({ url: pattern });
      if (tabs.length === 0) return null;
      return tabs.find((t) => t.active) || tabs.find((t) => t.highlighted) || tabs[0];
    } catch (error) {
      console.error('Lỗi khi tìm tab:', error);
      return null;
    }
  }, [pattern]);

  useEffect(() => {
    findMatchingTab().then((found) => { setTab(found); setIsLoading(false); });
  }, [findMatchingTab]);

  useEffect(() => {
    if (!chrome?.tabs) return;
    const handleChange = async () => setTab(await findMatchingTab());
    const events = [chrome.tabs.onCreated, chrome.tabs.onRemoved, chrome.tabs.onUpdated, chrome.tabs.onActivated, chrome.tabs.onHighlighted];
    events.forEach((ev) => ev.addListener(handleChange));
    chrome.windows.onFocusChanged.addListener(handleChange);
    return () => {
      events.forEach((ev) => ev.removeListener(handleChange));
      chrome.windows.onFocusChanged.removeListener(handleChange);
    };
  }, [findMatchingTab]);

  return {
    tab,
    isLoading,
    refetch: async () => { const found = await findMatchingTab(); setTab(found); return found; },
  };
}
