import {escapeHTML as escape} from './core.js';
import {getLanguage} from './i18n.js';
import {settingsPageHeading} from './settings-view.js';

const project = 'https://supabase.com/dashboard/project/';
const usage = 'https://supabase.com/dashboard/org/';
const roles = {
  archive: {project: 'fubuikclgsgcxviymshr', organization: 'pyuefjcsvkjpupoqvsys'},
  library: {project: 'cyslrsdcnbgatjrxgppz', organization: 'nfjgbarozxabdmbomeen'}
};
const local = (zh, en) => getLanguage() === 'en' ? en : zh;
const gb = bytes => `${(bytes / 1_000_000_000).toLocaleString(getLanguage(), {maximumFractionDigits: 2})} GB`;

function validDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function readableDate(date) {
  return new Intl.DateTimeFormat(getLanguage(), {dateStyle:'medium', timeStyle:'short'}).format(date);
}

function quotaRow(label, data) {
  if (!Number.isFinite(data?.used_bytes) || data.used_bytes < 0 || !Number.isFinite(data?.limit_bytes) || data.limit_bytes <= 0) {
    return `<div class="traffic-usage-row"><strong>${escape(label)}</strong><span>${local('暂无账单数据', 'Billing data unavailable')}</span></div>`;
  }
  const percent = data.used_bytes / data.limit_bytes;
  const ratio = new Intl.NumberFormat(getLanguage(), {style:'percent', maximumFractionDigits:1});
  const used = ratio.format(percent), left = ratio.format(Math.max(0, 1 - percent));
  const remaining = gb(Math.max(0, data.limit_bytes - data.used_bytes));
  const caption = local(`已用 ${used} · 剩余 ${left}（${remaining}）`, `${used} used · ${left} left (${remaining})`);
  return `<div class="traffic-usage-row"><strong>${escape(label)}</strong><progress max="1" value="${Math.min(1, percent)}" aria-label="${escape(label)}"></progress><span>${escape(caption)}</span></div>`;
}

function cards(values = {}) {
  return Object.entries(roles).map(([role, defaults]) => {
    const data = values[role];
    const label = role === 'archive' ? local('原项目 · 论文文件', 'Original project · Paper files') : local('新项目 · 账户与文献资料', 'New project · Accounts and library data');
    const org = /^[a-z0-9-]+$/i.test(data?.organization || '') ? data.organization : defaults.organization;
    const href = org ? usage + org + '/usage' : project + defaults.project;
    const reset = validDate(data?.reset_at), asOf = validDate(data?.reported_at);
    const eligible = reset && reset.getTime() > Date.now();
    const tip = eligible ? local('下次重置于 ', 'Next reset: ') + readableDate(reset)
      : local('请在 Supabase 用量页查看账单周期。', 'The billing cycle is available in the Supabase usage dashboard.');
    return `<section class="settings-card settings-panel traffic-usage-card"><h2>${escape(label)} <span class="help-tooltip" tabindex="0">?<span role="tooltip">${escape(tip)}</span></span></h2>
      ${quotaRow(local('非缓存出站', 'Uncached egress'), eligible ? data.uncached : null)}
      ${quotaRow(local('缓存出站', 'Cached egress'), eligible ? data.cached : null)}
      ${eligible && asOf ? `<small>${escape(local('统计于 ', 'Reported ') + readableDate(asOf))}</small>` : ''}
      <a href="${escape(href)}" target="_blank" rel="noopener">${local('在 Supabase 查看', 'Open in Supabase')} ↗</a></section>`;
  }).join('');
}

export function renderTrafficUsage({shell, api, back}) {
  const title = local('流量统计', 'Data transfer');
  shell(title, `<div class="content settings-page">
    ${settingsPageHeading(title, {back})}
    <div class="settings-grid" data-traffic-usage>${cards()}</div>
  </div>`);
  const root = document.querySelector('[data-traffic-usage]');
  api('traffic_usage').then(report => {
    if (root?.isConnected) root.innerHTML = cards(report.projects);
  }).catch(() => {});
}
