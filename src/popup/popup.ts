import './popup.css';
import { createChromeTransport } from '../shared/transport';
import { mountPopupApp } from './popup-app';

const root = document.getElementById('popup-root');
if (root) {
  const transport = createChromeTransport();
  mountPopupApp(root, transport);
}
