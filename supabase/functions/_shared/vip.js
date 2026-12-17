export async function isVipMember(service, userId, HTTPError) {
  const {data, error} = await service.from('account_vip_memberships')
    .select('enabled').eq('user_id', userId).maybeSingle();
  if (error) throw new HTTPError(503, 'VIP 状态读取失败，请稍后重试');
  return data?.enabled === true;
}

export async function selectModelProvider(service, userId, env, HTTPError, {fallbackToDeepSeek = false, openAIModel} = {}) {
  if (await isVipMember(service, userId, HTTPError)) {
    let key = env('OPENAI_API_KEY');
    if (!key) {
      const {data, error} = await service.rpc('paper_atlas_vip_openai_key');
      if (error && !fallbackToDeepSeek) throw new HTTPError(503, 'VIP 模型配置暂不可用，请稍后重试');
      if (!error) key = data;
    }
    if (key) return {key, name: openAIModel || env('OPENAI_MODEL') || 'gpt-5.4-mini', base: 'https://api.openai.com/v1', openAI: true};
    if (!fallbackToDeepSeek) throw new HTTPError(503, 'VIP 的 GPT 服务尚未配置，请联系管理员');
  }

  return deepSeekProvider(env, HTTPError);
}

export function deepSeekProvider(env, HTTPError) {
  const key = env('LLM_API_KEY') || env('DEEPSEEK_API_KEY');
  if (!key) throw new HTTPError(503, '尚未配置服务端 LLM_API_KEY（或 DEEPSEEK_API_KEY）');
  const base = env('LLM_BASE_URL') || 'https://api.deepseek.com';
  if (!base.startsWith('https://')) throw new HTTPError(503, '模型服务必须使用 HTTPS');
  return {key, name: env('LLM_MODEL') || 'deepseek-flash', base, openAI: false};
}

export function modelRequestBody(provider, messages, {json = false, maxTokens = 8192} = {}) {
  const body = {model: provider.name, messages};
  if (provider.openAI) {
    body.max_completion_tokens = maxTokens;
    body.store = false;
  } else {
    body.max_tokens = maxTokens;
    if (new URL(provider.base).hostname === 'api.deepseek.com') body.thinking = {type: 'disabled'};
    if (json) body.temperature = 0;
  }
  if (json) body.response_format = {type: 'json_object'};
  return body;
}

