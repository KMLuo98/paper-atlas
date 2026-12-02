import {escapeHTML as e} from './core.js';
import {getLanguage} from './i18n.js';

export function settingsText(zh, en) {
  return getLanguage() === 'en' ? en : zh;
}

export function settingsPageHeading(title, {back = '', account = ''} = {}) {
  return `<header class="settings-page-heading">
    <div class="settings-page-title">${back}<h1>${e(title)}</h1></div>
    ${account}
  </header>`;
}

export function settingsSectionHeading(icon, symbol, title, description = '') {
  return `<header class="settings-section-heading">
    <span class="settings-section-icon">${icon(symbol)}</span>
    <div><h2>${e(title)}</h2>${description ? `<p>${e(description)}</p>` : ''}</div>
  </header>`;
}
