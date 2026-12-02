create table public.account_vip_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.account_vip_memberships enable row level security;
revoke all on table public.account_vip_memberships from public, anon, authenticated;
grant select, insert, update on table public.account_vip_memberships to service_role;

create function public.paper_atlas_vip_openai_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = 'PAPER_ATLAS_VIP_OPENAI_API_KEY';
$$;

revoke all on function public.paper_atlas_vip_openai_key() from public, anon, authenticated;
grant execute on function public.paper_atlas_vip_openai_key() to service_role;
