function bytes(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function quota(data) {
  const used_bytes = bytes(data?.used_bytes), limit_bytes = bytes(data?.limit_bytes);
  return used_bytes !== null && limit_bytes > 0 ? {used_bytes, limit_bytes} : null;
}

function date(value) {
  const stamp = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(stamp) ? new Date(stamp).toISOString() : null;
}

export function publicTrafficReport(raw) {
  let report;
  try {report = JSON.parse(raw);} catch {return {};}
  const result = {};
  for (const role of ['archive', 'library']) {
    const data = report?.[role];
    if (!data || typeof data !== 'object') continue;
    result[role] = {
      organization: /^[a-z0-9-]{1,100}$/i.test(data.organization || '') ? data.organization : null,
      reported_at: date(data.reported_at), reset_at: date(data.reset_at),
      uncached: quota(data.uncached), cached: quota(data.cached)
    };
  }
  return result;
}
