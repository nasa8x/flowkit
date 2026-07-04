/**
 * @file ActionButtons.tsx
 * Action buttons: Open Flow Tab và Refresh Token.
 */

import { Button } from '@heroui/react';

/**
 * Action buttons: Open Flow Tab và Refresh Token.
 * Gửi Chrome runtime messages tới background service worker.
 */
export function ActionButtons() {
  const sendMessage = (type: string) => {
    chrome?.runtime?.sendMessage({ type }).catch(() => {});
  };

  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        variant="outline"
        className="flex-1"
        onPress={() => sendMessage('OPEN_FLOW_TAB')}
      >
        🌐 Open Flow Tab
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="flex-1"
        onPress={() => sendMessage('REFRESH_TOKEN')}
      >
        🔑 Refresh Token
      </Button>
    </div>
  );
}
