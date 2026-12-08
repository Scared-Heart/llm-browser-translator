import '../content/content.css';
import './options.css';
import { createChromeTransport } from '../shared/transport';
import { mountOptionsApp } from './options-app';

const root = document.getElementById('options-root');
if (root) {
  const transport = createChromeTransport();
  mountOptionsApp(root, transport);
}
