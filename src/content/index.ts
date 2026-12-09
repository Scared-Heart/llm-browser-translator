import {
  createDefaultSettings,
  isDomainAlwaysTranslated,
  isDomainBlocked,
} from '../shared/storage';
import { createChromeTransport } from '../shared/transport';
import type { ContentScriptMessage, ExtensionSettings } from '../shared/types';
import { FloatingBall } from './floating-ball';
import { InputTranslator } from './input-translator';
import { PageTranslator } from './page-translator';
import { SelectionPopup } from './selection-popup';
import {
  isYoutubeHost,
  YoutubeSubtitleController,
} from './youtube/youtube-subtitles-controller';

declare global {
  interface Window {
    __LUMINA_TRANSLATE_INITIALIZED__?: boolean;
  }
}

if (!window.__LUMINA_TRANSLATE_INITIALIZED__) {
  window.__LUMINA_TRANSLATE_INITIALIZED__ = true;

  const transport = createChromeTransport();
  let currentSettings: ExtensionSettings = createDefaultSettings();
  let floatingBall: FloatingBall | null = null;

  const pageTranslator = new PageTranslator({
    transport,
    getSettings: () => currentSettings,
    showLegacyStatusPill: false,
    onStatusChange: (status) => {
      floatingBall?.updateStatus(status);
    },
  });

  floatingBall = new FloatingBall({
    pageTranslator,
    transport,
    getSettings: () => currentSettings,
  });

  const selectionPopup = new SelectionPopup({
    transport,
    getSettings: () => currentSettings,
  });

  // Input box triple-space translator
  new InputTranslator({
    transport,
    getSettings: () => currentSettings,
  });

  // YouTube 双语字幕：仅在 youtube.com 顶层页面启用
  const youtubeController =
    window.top === window && isYoutubeHost(window.location.hostname)
      ? new YoutubeSubtitleController({
          transport,
          getSettings: () => currentSettings,
        })
      : null;

  // Load persisted settings immediately, sync UI, and trigger always-translate if matched
  const settingsReady = transport
    .getSettings()
    .then((settings) => {
      currentSettings = settings;
      pageTranslator.applySettings(settings);
      floatingBall?.updateSettings(settings);
      if (youtubeController) {
        youtubeController.start();
        youtubeController.applySettings(settings);
      }

      const host = window.location.hostname;
      if (
        host &&
        !isDomainBlocked(host, settings.domainBlocklist) &&
        isDomainAlwaysTranslated(host, settings.alwaysTranslateDomains) &&
        pageTranslator.getStatus().state === 'idle'
      ) {
        void pageTranslator.start();
      }
      return settings;
    })
    .catch(() => currentSettings);

  chrome.runtime.onMessage.addListener(
    (message: ContentScriptMessage, _sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return false;

      switch (message.type) {
        case 'SETTINGS_UPDATED': {
          currentSettings = message.payload;
          pageTranslator.applySettings(currentSettings);
          floatingBall?.updateSettings(currentSettings);
          youtubeController?.applySettings(currentSettings);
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
