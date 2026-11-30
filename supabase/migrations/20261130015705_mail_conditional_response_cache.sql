create table public.mail_cache_revisions (
 user_id uuid primary key references auth.users on delete cascade,
 versions jsonb not null default '{}'
);
alter table public.mail_cache_revisions enable row level security;
revoke all on public.mail_cache_revisions from public,anon,authenticated;
grant select on public.mail_cache_revisions to authenticated;
grant all on public.mail_cache_revisions to service_role;
create policy read_own on public.mail_cache_revisions for select to authenticated using ((select auth.uid())=user_id);

-- Internal trigger only: callers cannot supply an owner or invoke this directly.
create function mail_private.bump_cache_revision() returns trigger
language plpgsql security definer set search_path='' as $$
declare owner_id uuid; section text:=TG_ARGV[0];
begin
 if TG_OP='UPDATE' then
  if TG_TABLE_NAME='mail_messages' then
   if row(new.subject,new.preview,new.folder,new.direction,new.category_id,new.category_source,new.is_read,new.starred,new.is_answered,new.from_email,new.from_name,new.to_list,new.cc_list,new.attachments,new.received_at,new.in_reply_to,new.reference_ids,new.ai_error)
    is not distinct from row(old.subject,old.preview,old.folder,old.direction,old.category_id,old.category_source,old.is_read,old.starred,old.is_answered,old.from_email,old.from_name,old.to_list,old.cc_list,old.attachments,old.received_at,old.in_reply_to,old.reference_ids,old.ai_error) then return new;end if;
  elsif new is not distinct from old then return new;
  end if;
 end if;
 if TG_ARGV[1]='id' then
  owner_id:=case when TG_OP='DELETE' then old.id else new.id end;
 else
  owner_id:=case when TG_OP='DELETE' then old.user_id else new.user_id end;
 end if;
 if not exists(select 1 from auth.users where id=owner_id) then return null;end if;
 insert into public.mail_cache_revisions(user_id,versions) values(owner_id,jsonb_build_object(section,1))
 on conflict(user_id) do update set versions=jsonb_set(public.mail_cache_revisions.versions,array[section],to_jsonb(coalesce((public.mail_cache_revisions.versions->>section)::bigint,0)+1));
 return null;
end $$;
revoke all on function mail_private.bump_cache_revision() from public,anon,authenticated;
create trigger mail_cache_profile after insert or update or delete on public.profiles for each row execute function mail_private.bump_cache_revision('profile','id');
create trigger mail_cache_accounts after insert or update or delete on public.mail_accounts for each row execute function mail_private.bump_cache_revision('accounts','user_id');
create trigger mail_cache_contacts after insert or update or delete on public.mail_contacts for each row execute function mail_private.bump_cache_revision('contacts','user_id');
create trigger mail_cache_categories after insert or update or delete on public.mail_categories for each row execute function mail_private.bump_cache_revision('categories','user_id');
create trigger mail_cache_settings after insert or update or delete on public.mail_settings for each row execute function mail_private.bump_cache_revision('settings','user_id');
create trigger mail_cache_drafts after insert or update or delete on public.mail_drafts for each row execute function mail_private.bump_cache_revision('drafts','user_id');
create trigger mail_cache_messages after insert or update or delete on public.mail_messages for each row execute function mail_private.bump_cache_revision('counts','user_id');

create function public.mail_cache_versions(p_user uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select '{"profile":0,"accounts":0,"contacts":0,"categories":0,"settings":0,"drafts":0,"counts":0}'::jsonb||coalesce((select versions from public.mail_cache_revisions where user_id=p_user),'{}'::jsonb)
$$;
create function public.mail_message_cache_version(p_user uuid,p_id uuid) returns text
language sql stable security invoker set search_path='' as $$
 select md5(m.xmin::text||':'||coalesce((select string_agg(t.language||':'||t.xmin::text,',' order by t.language) from public.mail_translations t where t.user_id=p_user and t.message_id=p_id),'')||':'||coalesce((select s.is_replied::text from public.mail_message_status s where s.user_id=p_user and s.id=p_id),''))
 from public.mail_messages m where m.user_id=p_user and m.id=p_id
$$;
revoke all on function public.mail_cache_versions(uuid),public.mail_message_cache_version(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mail_cache_versions(uuid),public.mail_message_cache_version(uuid,uuid) to service_role;
