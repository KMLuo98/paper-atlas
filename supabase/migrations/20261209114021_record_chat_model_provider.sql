alter table public.chat_messages
  add column model_provider text,
  add constraint chat_messages_model_provider_check
    check (model_provider is null or (role = 'assistant' and model_provider in ('openai', 'deepseek')));
