-- Fixes from the 2026-12-24 database audit. Every function keeps its signature and grants (create or replace), so
-- clients already deployed keep working. Bodies start from their latest source; what changed is said above each one.

-- 1. Business date. (a) A second day-change edit put the shop back «before the switch», where nothing stopped the
--    date from going back: yesterday's closing became the live one and every cashier was signed out. The date now has
--    a floor on both sides of the switch, which also repairs rows already stored. (b) With a day-change time inside the
--    hour that repeats in October, the date went back for up to an hour (L33): the day now starts at one instant.
create or replace function private.business_date(p_shop_id uuid, p_at timestamptz default now())
returns date language plpgsql stable security definer set search_path = '' as $$
declare
  s public.shops;
  v_pending boolean;
  v_time time;
  v_day date;
begin
  select * into s from public.shops where id = p_shop_id;
  if not found then return null; end if;
  v_pending := s.day_change_switch_at is not null and p_at < s.day_change_switch_at;
  v_time := case when v_pending then coalesce(s.prev_day_change_time, s.day_change_time) else s.day_change_time end;
  v_day := ((p_at at time zone 'Europe/Athens') - v_time::interval)::date;
  -- the day starts at one instant, also when the clocks go back over it
  if p_at < ((v_day + v_time) at time zone 'Europe/Athens') then v_day := v_day - 1; end if;
  if s.day_change_switch_at is not null then
    -- a day that has started never goes back: from the switch on, at least its day; before it, at least the day before
    v_day := greatest(v_day, (s.day_change_switch_at at time zone 'Europe/Athens')::date - case when v_pending then 1 else 0 end);
  end if;
  return v_day;
end $$;

-- 2. set_day_change_time (body of 20261107000001_staff_sessions.sql): a missing time and '24:00' (a valid Postgres
--    time that shifts every day by one) get a named error (L31).
create or replace function public.set_day_change_time(p_shop_id uuid, p_time time) returns date
language plpgsql security definer set search_path = '' as $$
declare
  s public.shops;
  v_today date;
  v_in_force time;
begin
  perform private.require_owner(p_shop_id);
  if p_time is null or p_time >= time '24:00' then
    raise exception 'bad_day_change_time' using errcode = '22023';
  end if;
  select * into s from public.shops where id = p_shop_id for update;
  v_today := private.business_date(p_shop_id, now());
  v_in_force := case when s.day_change_switch_at is not null and now() < s.day_change_switch_at
                     then coalesce(s.prev_day_change_time, s.day_change_time)
                     else s.day_change_time end;
  update public.shops
     set prev_day_change_time = v_in_force,
         day_change_time = p_time,
         day_change_switch_at = ((v_today + 1) + v_in_force) at time zone 'Europe/Athens'
   where id = p_shop_id;
  return v_today + 1;
end $$;

-- 3. expense_suggestion_data (body of 20261117000002_multi_closing_history.sql): PostgREST returns at most 1000 rows and
--    the oldest came first, so a busy shop stopped learning new suppliers. The newest 1000 lines, still oldest first
--    (buildSupplierHistory reads later entries of a date as newer).
create or replace function public.expense_suggestion_data(p_token text) returns table(description text, cents bigint, business_date date)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_sess jsonb := private.staff_session(p_token);
begin
  if (v_sess ->> 'ok')::boolean is not true then return; end if;
  return query
  select z.d, z.c, z.bd from (
  select e ->> 'description' as d, (e ->> 'cents')::bigint as c, c.business_date as bd, c.closing_no as no, e_ord as ord
  from (select (v_sess ->> 'shop_id')::uuid as shop_id) s
  cross join lateral (select private.business_date(s.shop_id) as today) t
  cross join lateral (
    select x.business_date, x.closing_no, x.inputs
      from (select cur.business_date, cur.closing_no, cur.inputs,
                   max(cur.closing_no) over (partition by cur.business_date) as last_no
              from (select distinct on (cl.business_date, cl.closing_no) cl.business_date, cl.closing_no, cl.inputs
                      from public.closings cl
                     where cl.shop_id = s.shop_id and cl.voided_at is null
                       and cl.business_date between t.today - 180 and t.today
                     order by cl.business_date, cl.closing_no, cl.seq desc) cur) x
     where x.closing_no = x.last_no
        or not exists (select 1 from public.open_closings oc
                        where oc.shop_id = s.shop_id and oc.business_date = x.business_date
                          and oc.closing_no = 1 and oc.cash_mode = 'running')
  ) c
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(c.inputs -> 'expenses') = 'array' then c.inputs -> 'expenses' else '[]'::jsonb end) with ordinality as t2(e, e_ord)
  where jsonb_typeof(e) = 'object'
    and jsonb_typeof(e -> 'description') = 'string'
    and jsonb_typeof(e -> 'cents') = 'number'
    and (e ->> 'cents') ~ '^[0-9]{1,15}$'
  order by c.business_date desc, c.closing_no desc, e_ord desc
  limit 1000) z   -- PostgREST cuts at max-rows (1000): keep the newest lines, in the old order
  order by z.bd, z.no, z.ord;
end $$;

-- 4. join_shop (body of 20261114000003_pin_lockout.sql): a join that read the key just before «Νέος σύνδεσμος» replaced
--    it stayed in the store. The key row is held until commit: the replacement waits and then removes this phone too,
--    or the join sees that its key is gone.
create or replace function public.join_shop(p_key text, p_label text default '', p_switch boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_key text := upper(regexp_replace(coalesce(p_key, ''), '[^A-Za-z0-9]', '', 'g'));
  v_shop uuid;
  v_cur uuid;
  v_revoked timestamptz;
begin
  if v_uid is null or not private.is_anonymous() then
    raise exception 'not_a_device_session' using errcode = '42501';
  end if;
  select k.shop_id into v_shop from public.shop_join_keys k where k.key = v_key;
  if v_shop is null then raise exception 'invalid_code' using errcode = '22023'; end if;
  -- Hold the key until commit: owner_rotate_join_key waits for us and then removes this phone too, or we see the new key.
  perform 1 from public.shops where id = v_shop for key share;
  perform 1 from public.shop_join_keys where shop_id = v_shop and key = v_key for share;
  if not found then raise exception 'invalid_code' using errcode = '22023'; end if;

  select d.shop_id, d.revoked_at into v_cur, v_revoked from public.devices d where d.user_id = v_uid for update;
  if v_cur = v_shop then
    update public.devices set revoked_at = null where user_id = v_uid;
  else
    if v_cur is not null and v_revoked is null and not coalesce(p_switch, false) then
      raise exception 'other_shop' using errcode = '22023';
    end if;
    update public.staff_sessions set revoked_at = now() where device_user_id = v_uid and revoked_at is null;
    delete from public.device_staff_trust where device_user_id = v_uid;
    insert into public.devices (user_id, shop_id, label)
    values (v_uid, v_shop, left(btrim(coalesce(p_label, '')), 60))
    on conflict (user_id) do update
      set shop_id = excluded.shop_id, label = excluded.label, revoked_at = null, created_at = now(),
          last_seen_at = null, last_staff_id = null, locked_until = null, lock_level = 0;
  end if;

  -- Dead copies stop piling up: the shop's other devices unused for 30 days go.
  delete from public.devices d
   where d.shop_id = v_shop and d.user_id <> v_uid
     and coalesce(d.last_seen_at, d.created_at) < now() - interval '30 days';
  return v_shop;
end $$;

-- 5. owner_rotate_join_key / owner_remove_device (bodies of 20261117000003_shop_roles.sql): the key first, then devices,
--    then sessions — the order of join_shop and staff_sign_in, so they cannot deadlock. Removing a device never touches
--    a phone that moved to another shop in the meantime.
create or replace function public.owner_rotate_join_key(p_shop_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
begin
  perform private.require_role(p_shop_id, array['owner', 'manager']);
  v_key := private.new_join_key();
  insert into public.shop_join_keys (shop_id, key) values (p_shop_id, v_key)
  on conflict (shop_id) do update set key = excluded.key, created_at = now();
  -- key first (blocks joins), then devices before sessions (the order of staff_sign_in / join_shop)
  delete from public.devices where shop_id = p_shop_id;
  update public.staff_sessions set revoked_at = now() where shop_id = p_shop_id and revoked_at is null;
  return v_key;
end $$;

create or replace function public.owner_remove_device(p_device_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_shop uuid;
begin
  select d.shop_id into v_shop from public.devices d where d.user_id = p_device_user_id;
  if v_shop is null then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  perform private.require_role(v_shop, array['owner', 'manager']);
  delete from public.devices where user_id = p_device_user_id and shop_id = v_shop;
  if not found then return; end if;   -- moved to another shop meanwhile
  update public.staff_sessions set revoked_at = now() where device_user_id = p_device_user_id and revoked_at is null;
end $$;

-- 6. set_staff_pin (body of 20261117000003_shop_roles.sql): a new PIN also ends the cashier's open sessions, so whoever
--    used the old PIN is out at once and not at the next day change.
create or replace function public.set_staff_pin(p_staff_id uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_shop uuid;
begin
  select shop_id into v_shop from public.staff where id = p_staff_id and erased_at is null;
  if v_shop is null then
    raise exception 'not_owner' using errcode = '42501';  -- don't reveal whether the staff id exists
  end if;
  perform private.require_role(v_shop, array['owner', 'manager']);
  perform private.check_pin(p_pin);
  update public.staff
     set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), failed_attempts = 0, locked_until = null,
         lock_level = 0
   where id = p_staff_id;
  update public.staff_sessions set revoked_at = now() where staff_id = p_staff_id and revoked_at is null;
end $$;

-- 7. closing_field_ok (body of 20261108000001b_open_closing_validation.sql): `order` was any JSON number, so one line
--    could carry 100 000 digits into every snapshot. Clients send Date.now() (13 digits).
create or replace function private.closing_field_ok(p_key text, p_value jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare v_keys text[];
begin
  if p_key is null or p_value is null
     or p_key !~ '^(d:[0-9]{1,6}|c:[A-Za-z0-9_-]{1,40}|e:[A-Za-z0-9-]{1,64}(:[da])?)$' then
    return false;
  end if;
  v_keys := private.jsonb_keys_sorted(p_value);
  if v_keys is null then return false; end if;

  if p_key ~ '^e:[A-Za-z0-9-]{1,64}$' then
    return v_keys = array['addedBy', 'order', 'removed']
       and coalesce(jsonb_typeof(p_value -> 'removed') = 'boolean', false)
       and coalesce(jsonb_typeof(p_value -> 'order') = 'number' and char_length(p_value ->> 'order') <= 32, false)
       and coalesce(jsonb_typeof(p_value -> 'addedBy') = 'object', false);
  end if;
  if p_key ~ '^d:' then
    return v_keys = array['mode', 'text']
       and coalesce(jsonb_typeof(p_value -> 'text') = 'string' and char_length(p_value ->> 'text') <= 200, false)
       and coalesce(p_value ->> 'mode' in ('amount', 'count'), false);
  end if;
  -- c:<id>, e:<id>:d, e:<id>:a
  return v_keys = array['text']
     and coalesce(jsonb_typeof(p_value -> 'text') = 'string' and char_length(p_value ->> 'text') <= 200, false);
end $$;

-- 8. owner_remove_member (body of 20261117000003_shop_roles.sql): the email is only needed while the person has (or is
--    offered) access. The row and its display name stay for history; the email goes, also from rows removed earlier.
create or replace function public.owner_remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_shop uuid;
begin
  select m.shop_id into v_shop from public.shop_members m where m.id = p_member and m.removed_at is null;
  if v_shop is null then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  perform private.require_owner(v_shop);
  update public.shop_members set removed_at = now(), invite_token_hash = null, email = null where id = p_member;
end $$;
update public.shop_members set email = null where removed_at is not null and email is not null;

-- 9. Lookups without an index: a person's access links (my_shops, shop_role, deleting an auth user; L114) and the
--    devices a cashier used last (erasing or deleting staff).
create index shop_members_user_idx on public.shop_members (user_id) where user_id is not null;
create index devices_last_staff_idx on public.devices (last_staff_id) where last_staff_id is not null;
