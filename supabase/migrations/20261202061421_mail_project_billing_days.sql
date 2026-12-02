create function mail_private.transfer_period(at_time timestamptz,p_project text) returns date
language sql immutable set search_path='' as $$
 with config as(select case when p_project='cyslrsdcnbgatjrxgppz' then 2 else 16 end as reset_day)
 select (date_trunc('month',at_time at time zone 'Asia/Shanghai')+
  case when extract(day from at_time at time zone 'Asia/Shanghai')<reset_day then interval '-1 month' else interval '0 months' end+
  (reset_day-1)*interval '1 day')::date from config
$$;
revoke all on function mail_private.transfer_period(timestamptz,text) from public,anon,authenticated;
grant execute on function mail_private.transfer_period(timestamptz,text) to service_role;

create or replace function public.mail_record_egress(p_project text,p_bytes bigint,p_receipt uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_project not in ('fubuikclgsgcxviymshr','cyslrsdcnbgatjrxgppz') or p_bytes<0 or p_bytes>104857600 or p_receipt is null then raise exception 'Invalid transfer receipt';end if;
 insert into mail_private.transfer_receipts(id) values(p_receipt) on conflict do nothing;
 if not found then return;end if;
 insert into mail_private.transfer_usage(project_ref,period_start,bytes)
 values(p_project,mail_private.transfer_period(now(),p_project),p_bytes)
 on conflict(project_ref,period_start) do update set bytes=mail_private.transfer_usage.bytes+excluded.bytes;
 delete from mail_private.transfer_receipts where created_at<now()-interval '7 days';
end$$;
revoke all on function public.mail_record_egress(text,bigint,uuid) from public,anon,authenticated;
grant execute on function public.mail_record_egress(text,bigint,uuid) to service_role;

create or replace function public.mail_egress_usage(p_project text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('used_bytes',coalesce(t.bytes,0),'limit_bytes',5000000000::bigint,
  'measured_since',t.first_seen_at,'reported_at',now(),
  'reset_at',(mail_private.transfer_period(now(),p_project)+interval '1 month') at time zone 'Asia/Shanghai',
  'source','site_meter','scope','mail_api_response_bodies')
 from (values(1)) seed(n) left join mail_private.transfer_usage t
 on t.project_ref=p_project and t.period_start=mail_private.transfer_period(now(),p_project)
$$;
revoke all on function public.mail_egress_usage(text) from public,anon,authenticated;
grant execute on function public.mail_egress_usage(text) to service_role;

-- Preserve the new organization's existing measurements while correcting their period.
with moved as (
 delete from mail_private.transfer_usage
 where project_ref='cyslrsdcnbgatjrxgppz'
 and period_start<>mail_private.transfer_period(first_seen_at,project_ref)
 returning *
)
insert into mail_private.transfer_usage(project_ref,period_start,bytes,first_seen_at)
select project_ref,mail_private.transfer_period(first_seen_at,project_ref),sum(bytes),min(first_seen_at)
from moved group by project_ref,mail_private.transfer_period(first_seen_at,project_ref)
on conflict(project_ref,period_start) do update
set bytes=mail_private.transfer_usage.bytes+excluded.bytes,
 first_seen_at=least(mail_private.transfer_usage.first_seen_at,excluded.first_seen_at);
notify pgrst,'reload schema';
