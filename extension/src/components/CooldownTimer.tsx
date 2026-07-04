import { useEffect, useState } from 'react';

export function CooldownTimer() {
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [reason, setReason] = useState<string>('');

  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval>;

    const startTimer = (resumeAt: number) => {
      clearInterval(intervalId);
      const update = () => {
        const remaining = Math.floor((resumeAt - Date.now()) / 1000);
        if (remaining <= 0) {
          setTimeLeft(0);
          clearInterval(intervalId);
        } else {
          setTimeLeft(remaining);
        }
      };
      update();
      intervalId = setInterval(update, 1000);
    };

    // Lấy trạng thái hiện tại lúc mới mở giao diện
    chrome.storage.local.get(['cooldown'], (result) => {
      if (result.cooldown?.resumeAt) {
        startTimer(result.cooldown.resumeAt);
        setReason(result.cooldown.reason);
      }
    });

    // Lắng nghe realtime nếu Background cập nhật trạng thái mới
    const storageListener = (changes: { [key: string]: chrome.storage.StorageChange }) => {
      if (changes.cooldown) {
        const newValue = changes.cooldown.newValue;
        if (newValue?.resumeAt) {
          startTimer(newValue.resumeAt);
          setReason(newValue.reason);
        } else {
          setTimeLeft(0);
        }
      }
    };
    chrome.storage.onChanged.addListener(storageListener);

    return () => {
      clearInterval(intervalId);
      chrome.storage.onChanged.removeListener(storageListener);
    };
  }, []);

  if (timeLeft <= 0) return null;

  const m = Math.floor(timeLeft / 60).toString().padStart(2, '0');
  const s = (timeLeft % 60).toString().padStart(2, '0');

  return (
    <div className="fixed bottom-4 left-4 right-4 z-[999] p-4 bg-yellow-100/95 backdrop-blur-sm text-yellow-800 rounded-lg shadow-xl border border-yellow-300">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-bold text-sm">System Cooldown</h3>
          <p className="text-xs mt-1 text-yellow-700 opacity-80">{reason}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <div className="text-2xl font-mono font-bold flex items-center gap-2 bg-yellow-200/50 px-3 py-1 rounded-md">
            <span>⏱</span> {m}:{s}
          </div>
          <button 
            onClick={() => {
              chrome.runtime.sendMessage({ type: "RESET_COOLDOWN" });
              setTimeLeft(0);
            }}
            className="text-[10px] uppercase font-bold tracking-wider text-yellow-800 hover:text-yellow-900 bg-yellow-300 hover:bg-yellow-400 px-2 py-0.5 rounded shadow-sm transition-colors"
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
