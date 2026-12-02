create table mail_private.transfer_usage (
 project_ref text not null,
 period_start date not null,
 bytes bigint not null default 0 check(bytes>=0),
 first_seen_at timestamptz not null default now(),
 primary key(project_ref,period_start)
);
create table mail_private.transfer_receipts (
 id uuid primary key,
 created_at timestamptz not null default now()
);
create index on mail_private.transfer_receipts(created_at);
alter table mail_private.transfer_usage enable row level security;
alter table mail_private.transfer_receipts enable row level security;
create policy "Service role manages transfer totals" on mail_private.transfer_usage for all to service_role using(true) with check(true);
create policy "Service role deduplicates transfer receipts" on mail_private.transfer_receipts for all to service_role using(true) with check(true);
revoke all on mail_private.transfer_usage,mail_private.transfer_receipts from public,anon,authenticated;
grant all on mail_private.transfer_usage,mail_private.transfer_receipts to service_role;

create function mail_private.transfer_period(at_time timestamptz) returns date
language sql immutable set search_path='' as $$
 select (date_trunc('month',at_time at time zone 'Asia/Shanghai')+
  case when extract(day from at_time at time zone 'Asia/Shanghai')<16 then interval '-1 month' else interval '0 months' end+
  interval '15 days')::date
$$;
revoke all on function mail_private.transfer_period(timestamptz) from public,anon,authenticated;
grant execute on function mail_private.transfer_period(timestamptz) to service_role;

create function public.mail_record_egress(p_project text,p_bytes bigint,p_receipt uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_project not in ('fubuikclgsgcxviymshr','cyslrsdcnbgatjrxgppz') or p_bytes<0 or p_bytes>104857600 or p_receipt is null then raise exception 'Invalid transfer receipt';end if;
 insert into mail_private.transfer_receipts(id) values(p_receipt) on conflict do nothing;
 if not found then return;end if;
 insert into mail_private.transfer_usage(project_ref,period_start,bytes)
 values(p_project,mail_private.transfer_period(now()),p_bytes)
 on conflict(project_ref,period_start) do update set bytes=mail_private.transfer_usage.bytes+excluded.bytes;
 delete from mail_private.transfer_receipts where created_at<now()-interval '7 days';
end$$;
revoke all on function public.mail_record_egress(text,bigint,uuid) from public,anon,authenticated;
grant execute on function public.mail_record_egress(text,bigint,uuid) to service_role;

create function public.mail_egress_usage(p_project text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('used_bytes',coalesce(t.bytes,0),'limit_bytes',5000000000::bigint,
  'measured_since',t.first_seen_at,'reported_at',now(),
  'reset_at',(mail_private.transfer_period(now())+interval '1 month') at time zone 'Asia/Shanghai',
  'source','site_meter','scope','mail_api_response_bodies')
 from (values(1)) seed(n) left join mail_private.transfer_usage t
 on t.project_ref=p_project and t.period_start=mail_private.transfer_period(now())
$$;
revoke all on function public.mail_egress_usage(text) from public,anon,authenticated;
grant execute on function public.mail_egress_usage(text) to service_role;
notify pgrst,'reload schema';
