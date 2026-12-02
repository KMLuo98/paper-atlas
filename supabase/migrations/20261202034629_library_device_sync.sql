create schema if not exists paper_atlas_private;
revoke all on schema paper_atlas_private from public, anon, authenticated;

create table public.library_sync_revisions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0)
);

create table public.library_sync_entries (
  user_id uuid not null references public.library_sync_revisions(user_id) on delete cascade,
  kind text not null check (kind in ('paper', 'author', 'profile')),
  row_id uuid not null,
  revision bigint not null,
  removed boolean not null,
  primary key (user_id, kind, row_id)
);

create unique index library_sync_entries_revision on public.library_sync_entries (user_id, revision);
alter table public.library_sync_revisions enable row level security;
alter table public.library_sync_entries enable row level security;
revoke all on public.library_sync_revisions, public.library_sync_entries from public, anon, authenticated;
grant select on public.library_sync_revisions, public.library_sync_entries to authenticated;
create policy read_own on public.library_sync_revisions for select to authenticated
  using (user_id = (select auth.uid()));
create policy read_own on public.library_sync_entries for select to authenticated
  using (user_id = (select auth.uid()));

create function paper_atlas_private.record_library_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  changed_id uuid := case when tg_op = 'DELETE' then old.id else new.id end;
  changed_user uuid;
  next_revision bigint;
begin
  if tg_argv[0] = 'profile' then
    changed_user := changed_id;
  else
    changed_user := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  end if;
  -- Account removal cascades through the source tables and discards the whole sync history.
  if not exists (select 1 from auth.users where id = changed_user) then return null; end if;

  insert into public.library_sync_revisions as r (user_id, revision) values (changed_user, 1)
  on conflict (user_id) do update set revision = r.revision + 1
  returning revision into next_revision;

  insert into public.library_sync_entries (user_id, kind, row_id, revision, removed)
  values (changed_user, tg_argv[0], changed_id, next_revision, tg_op = 'DELETE')
  on conflict (user_id, kind, row_id) do update
    set revision = excluded.revision, removed = excluded.removed;
  return null;
end;
$$;
revoke all on function paper_atlas_private.record_library_change() from public, anon, authenticated;

-- Allocate revisions when committing, after the transaction has locked its source rows.
create constraint trigger library_sync_papers after insert or update or delete on public.papers
  deferrable initially deferred for each row execute function paper_atlas_private.record_library_change('paper');
create constraint trigger library_sync_authors after insert or update or delete on public.author_profiles
  deferrable initially deferred for each row execute function paper_atlas_private.record_library_change('author');
create constraint trigger library_sync_profile after insert or update or delete on public.profiles
  deferrable initially deferred for each row execute function paper_atlas_private.record_library_change('profile');

create function public.paper_atlas_library_changes(p_after bigint default null, p_until bigint default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with current_revision as (
    select coalesce((select revision from public.library_sync_revisions where user_id = (select auth.uid())), 0) as revision
  ), bounds as (
    select revision, least(revision, coalesce(p_until, revision)) as ceiling from current_revision
  ), page as (
    select e.kind, e.row_id, e.revision, e.removed
    from public.library_sync_entries e cross join bounds b
    where e.user_id = (select auth.uid()) and e.revision > p_after and e.revision <= b.ceiling
    order by e.revision limit 200
  )
  select jsonb_build_object(
    'revision', b.revision::text, 'until', b.ceiling::text,
    'changes', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', kind, 'id', row_id, 'revision', revision::text, 'removed', removed
    ) order by revision) from page), '[]'::jsonb)
  ) from bounds b;
$$;
revoke all on function public.paper_atlas_library_changes(bigint, bigint) from public, anon, authenticated;
grant execute on function public.paper_atlas_library_changes(bigint, bigint) to authenticated;
