create table mail_private.replica_control (
 singleton boolean primary key default true check (singleton),
 mode text not null default 'primary' check (mode in ('primary','snapshot','standby')),
 database_ready boolean not null default false,
 files_ready boolean not null default false,
 writes_ready boolean not null default false,
 copied_at timestamptz,
 report jsonb not null default '{}'::jsonb
);
revoke all on mail_private.replica_control from public,anon,authenticated;
alter table mail_private.replica_control enable row level security;
create policy "Service role manages replica readiness" on mail_private.replica_control for all to service_role using(true) with check(true);
grant usage on schema mail_private to service_role;
grant all on mail_private.replica_control to service_role;
insert into mail_private.replica_control(singleton) values(true);

create function public.mail_replica_state() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('mode',mode,'database_ready',database_ready,
   'files_ready',files_ready,'writes_ready',writes_ready,'copied_at',copied_at,
   'read_only',mode<>'primary' and not writes_ready,'report',report)
 from mail_private.replica_control where singleton
$$;
revoke all on function public.mail_replica_state() from public,anon,authenticated;
grant execute on function public.mail_replica_state() to service_role;
notify pgrst,'reload schema';
