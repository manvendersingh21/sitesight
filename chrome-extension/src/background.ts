declare const chrome: {
  runtime: {
    onInstalled: { addListener: (cb: () => void) => void };
    sendMessage: (msg: unknown) => Promise<void>;
  };
  sidePanel?: {
    setPanelBehavior?: (opts: { openPanelOnActionClick: boolean }) => Promise<void>;
    open?: (opts: { windowId?: number }) => Promise<void>;
  };
  contextMenus?: {
    create: (props: { id: string; title: string; contexts: string[] }) => void;
    onClicked: {
      addListener: (
        cb: (
          info: { menuItemId: string; selectionText?: string; pageUrl?: string },
          tab?: { windowId?: number; title?: string; url?: string },
        ) => void,
      ) => void;
    };
  };
  storage: {
    local: {
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

const MENU_ID = 'sitesight_clip_selection';

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true });
  chrome.contextMenus?.create({
    id: MENU_ID,
    title: 'Clip to SiteSight with Gemini Nano 4',
    contexts: ['selection', 'page'],
  });
});

chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  const clip = {
    text: (info.selectionText || '').trim(),
    sourceUrl: info.pageUrl || tab?.url || '',
    sourceTitle: tab?.title || '',
    clippedAt: new Date().toISOString(),
  };
  void chrome.storage.local.set({ sitesightLatestClip: clip }).then(() => {
    void chrome.runtime.sendMessage({ type: 'SITESIGHT_CLIP_UPDATED', clip }).catch(() => {});
  });
  if (tab?.windowId !== undefined) {
    void chrome.sidePanel?.open?.({ windowId: tab.windowId }).catch(() => {});
  }
});
