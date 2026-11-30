import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { CLIP_QUEUE_STORAGE_KEY, loadClipQueue, type QueuedClipItem } from '../hybridClipper';

export type ExtensionClipMessage = {
  type?: string;
  clip?: {
    text?: string;
    sourceUrl?: string;
  };
};

type ChromeExtApi = {
  storage?: {
    local?: {
      get: (keys: string[]) => Promise<{ sitesightLatestClip?: { text?: string; sourceUrl?: string } }>;
      set?: (items: Record<string, unknown>) => Promise<void>;
    };
    onChanged?: {
      addListener: (cb: (changes: Record<string, unknown>, areaName: string) => void) => void;
      removeListener?: (cb: (changes: Record<string, unknown>, areaName: string) => void) => void;
    };
  };
  runtime?: {
    onMessage?: {
      addListener: (cb: (msg: ExtensionClipMessage) => void) => void;
      removeListener?: (cb: (msg: ExtensionClipMessage) => void) => void;
    };
  };
};

function getExtChrome(): ChromeExtApi | undefined {
  return (globalThis as { chrome?: ChromeExtApi }).chrome;
}

export type UseExtensionClipSyncOptions = {
  initialClipText: string;
  initialSourceUrl: string;
};

export type UseExtensionClipSyncResult = {
  clipText: string;
  setClipText: Dispatch<SetStateAction<string>>;
  sourceUrl: string;
  setSourceUrl: Dispatch<SetStateAction<string>>;
  queue: QueuedClipItem[];
  setQueue: Dispatch<SetStateAction<QueuedClipItem[]>>;
  refreshQueue: () => Promise<void>;
  isOnline: boolean;
};

export function useExtensionClipSync({
  initialClipText,
  initialSourceUrl,
}: UseExtensionClipSyncOptions): UseExtensionClipSyncResult {
  const [clipText, setClipText] = useState(initialClipText);
  const [sourceUrl, setSourceUrl] = useState(initialSourceUrl);
  const [queue, setQueue] = useState<QueuedClipItem[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const refreshQueue = useCallback(async () => {
    const items = await loadClipQueue();
    setQueue(items);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const extChrome = getExtChrome();

    void loadClipQueue().then((items) => {
      if (!cancelled) {
        setQueue(items);
      }
    });

    void extChrome?.storage?.local
      ?.get(['sitesightLatestClip'])
      ?.then((data) => {
        if (!cancelled && data?.sitesightLatestClip?.text) {
          setClipText(data.sitesightLatestClip.text);
          setSourceUrl(data.sitesightLatestClip.sourceUrl || '');
        }
      })
      .catch(() => {});

    const handleRuntimeMessage = (msg: ExtensionClipMessage) => {
      if (msg?.type === 'SITESIGHT_CLIP_UPDATED' && msg.clip?.text) {
        setClipText(msg.clip.text);
        setSourceUrl(msg.clip.sourceUrl || '');
      }
    };
    extChrome?.runtime?.onMessage?.addListener(handleRuntimeMessage);

    const handleStorageChange = (changes: Record<string, unknown>, areaName: string) => {
      if (areaName === 'local' && CLIP_QUEUE_STORAGE_KEY in changes) {
        void loadClipQueue().then((items) => {
          if (!cancelled) {
            setQueue(items);
          }
        });
      }
    };
    extChrome?.storage?.onChanged?.addListener(handleStorageChange);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      cancelled = true;
      extChrome?.runtime?.onMessage?.removeListener?.(handleRuntimeMessage);
      extChrome?.storage?.onChanged?.removeListener?.(handleStorageChange);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    };
  }, []);

  return {
    clipText,
    setClipText,
    sourceUrl,
    setSourceUrl,
    queue,
    setQueue,
    refreshQueue,
    isOnline,
  };
}
