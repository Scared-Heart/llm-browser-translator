import { createDefaultSettings } from '../shared/storage';
import { createChromeTransport } from '../shared/transport';
import type { ContentScriptMessage, ExtensionSettings } from '../shared/types';
import { PageTranslator } from './page-translator';
import { SelectionPopup } from './selection-popup';

declare global {
  interface Window {
    __LUMINA_TRANSLATE_INITIALIZED__?: boolean;
  }
}

if (!window.__LUMINA_TRANSLATE_INITIALIZED__) {
  window.__LUMINA_TRANSLATE_INITIALIZED__ = true;

  const transport = createChromeTransport();
  let currentSettings: ExtensionSettings = createDefaultSettings();

  const pageTranslator = new PageTranslator({
    transport,
    getSettings: () => currentSettings,
  });

  const selectionPopup = new SelectionPopup({
    transport,
    getSettings: () => currentSettings,
  });

  // Load persisted settings immediately and track readiness so dynamically injected tabs
  // always execute commands using the user's saved configuration.
  const settingsReady = transport
    .getSettings()
    .then((settings) => {
      currentSettings = settings;
      return settings;
    })
    .catch(() => currentSettings);

  chrome.runtime.onMessage.addListener(
    (message: ContentScriptMessage, _sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return false;

      switch (message.type) {
        case 'SETTINGS_UPDATED': {
          currentSettings = message.payload;
          sendResponse({ ok: true });
          return false;
        }

        case 'TOGGLE_PAGE_TRANSLATE': {
          void settingsReady
            .then(() => pageTranslator.toggle(message.payload?.displayMode))
            .then((status) => sendResponse(status))
            .catch(() => sendResponse(pageTranslator.getStatus()));
          return true;
        }

        case 'SET_PAGE_DISPLAY_MODE': {
          const status = pageTranslator.setDisplayMode(
            message.payload.displayMode,
          );
          sendResponse(status);
          return false;
        }

        case 'GET_PAGE_STATUS': {
          sendResponse(pageTranslator.getStatus());
          return false;
        }

        case 'TRANSLATE_SELECTION_TEXT': {
          void settingsReady
            .then(() => {
              selectionPopup.translateSelection(message.payload?.text);
              sendResponse({ ok: true });
            })
            .catch(() => {
              selectionPopup.translateSelection(message.payload?.text);
              sendResponse({ ok: true });
            });
          return true;
        }
      }
      return false;
    },
  );
}
