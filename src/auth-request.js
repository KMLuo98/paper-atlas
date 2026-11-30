export function createAuthSessionStorage(remembered, tab, sessionKey) {
  const tabOnlyKey = sessionKey + '-tab-only';
  // Older versions saved unchecked logins in this tab and stored the preference across tabs.
  if (tab.getItem(sessionKey) !== null) tab.setItem(tabOnlyKey, 'true');
  const active = () => tab.getItem(tabOnlyKey) === 'true' ? tab : remembered;
  return {
    getItem: key => active().getItem(key),
    setItem: (key, value) => active().setItem(key, value),
    removeItem: key => active().removeItem(key),
    remember(value) {
      if (value) {
        tab.removeItem(sessionKey);
        tab.removeItem(tabOnlyKey);
      } else {
        tab.setItem(tabOnlyKey, 'true');
      }
    }
  };
}

export async function invokeWithSessionRetry(client, options) {
  let result = await client.functions.invoke('library-api', options);
  if (result.error?.context?.status !== 401) return result;
  const {data} = await client.auth.getSession();
  if (!data.session) return result;
  const refreshed = await client.auth.refreshSession();
  if (refreshed.error || !refreshed.data.session) throw new Error('登录已失效，请退出后重新登录');
  // Only replay an authentication rejection; never repeat paid AI work on timeouts.
  return client.functions.invoke('library-api', options);
}

export async function apiFailure(error) {
  let message = error.message;
  try {
    const body = await error.context.json();
    message = [body?.error,body?.message,message].find(value=>typeof value==='string'&&value);
  } catch {}
  return Object.assign(new Error(message), {
    status: error.context?.status,
    retryAfter: Number(error.context?.headers?.get('Retry-After')) || 61
  });
}


export function authErrorMessage(error, language = 'zh') {
  const english = language === 'en';
  const message = typeof error?.message === 'string' ? error.message : '';
  if (/\bexceed_egress_quota\b/i.test(message)) {
    return english ? 'The cloud project has exceeded its data transfer quota. Sign-in is temporarily unavailable.'
      : '云端项目已超出流量配额，登录暂时不可用。';
  }
  if (error?.status === 402) {
    return english ? 'The cloud provider has temporarily restricted this project.'
      : '云端服务商暂时限制了此项目。';
  }
  if (error?.code === 'invalid_credentials' || /invalid login/i.test(message)) {
    return english ? 'Incorrect username, email or password' : '用户名、邮箱或密码不正确';
  }
  return message || (english ? 'Unable to complete the account operation.' : '账号操作暂时无法完成。');
}
