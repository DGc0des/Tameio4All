-- 210 — fixes of 20261224000001_audit_fixes. One transaction, ends in ROLLBACK.
-- private.* functions and the clock-dependent checks run as the postgres role (see 060).
begin;
insert into auth.users (id, instance_id, aud, role, email, is_anonymous, email_confirmed_at, created_at, updated_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a1@test.local', false, now(), now(), now()),
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null, true, null, now(), now()),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null, true, null, now(), now());

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
select set_config('t.shop', public.create_shop('Shop A', '{"schema":1,"maxExpenses":30}')::text, true);
select set_config('t.shop2', public.create_shop('Shop B', '{"schema":1,"maxExpenses":30}')::text, true);
select set_config('t.maria', public.create_staff(current_setting('t.shop')::uuid, 'ΜΑΡΙΑ', '123456')::text, true);
select set_config('t.code', public.owner_get_join_key(current_setting('t.shop')::uuid), true);
select set_config('t.code2', public.owner_get_join_key(current_setting('t.shop2')::uuid), true);
reset role;

-- T1 a second edit between the old and the new time keeps the day that has started.
-- Stored shape after the change of 10/12 (04:00 → 10:00) and a second one on 11/12 08:00 (business date 11/12).
do $$
declare v_shop uuid := current_setting('t.shop')::uuid;
begin
  update public.shops set prev_day_change_time = '10:00', day_change_time = '06:00',
         day_change_switch_at = '2026-12-12 10:00 Europe/Athens' where id = v_shop;
  if private.business_date(v_shop, '2026-12-11 08:00 Europe/Athens') <> '2026-12-11' then
    raise exception 'T1 the date went back to %', private.business_date(v_shop, '2026-12-11 08:00 Europe/Athens');
  end if;
  if private.business_date(v_shop, '2026-12-12 09:59 Europe/Athens') <> '2026-12-11'
     or private.business_date(v_shop, '2026-12-12 10:00 Europe/Athens') <> '2026-12-12'
     or private.business_date(v_shop, '2026-12-13 05:59 Europe/Athens') <> '2026-12-12'
     or private.business_date(v_shop, '2026-12-13 06:00 Europe/Athens') <> '2026-12-13' then
    raise exception 'T1 wrong date around the switch';
  end if;
end $$;

-- T2 the real function, edited many times in a row: today's date never moves
do $$
declare v_shop uuid := current_setting('t.shop')::uuid; v_before date; t time;
begin
  update public.shops set day_change_time = '04:00', prev_day_change_time = null, day_change_switch_at = null where id = v_shop;
  v_before := private.business_date(v_shop, now());
  foreach t in array array['23:59', '00:00', '12:00', '03:30', '18:00', '04:00']::time[] loop
    perform public.set_day_change_time(v_shop, t);
    if private.business_date(v_shop, now()) <> v_before then raise exception 'T2 the date moved after setting %', t; end if;
  end loop;
end $$;

-- T3 a minute-by-minute walk over both clock changes never goes back, for times inside and outside the repeated hour
do $$
declare v_shop uuid := current_setting('t.shop')::uuid; t time; v_prev date; v_cur date; m int; v_from timestamptz;
begin
  foreach t in array array['00:00', '03:00', '03:30', '03:59', '04:00']::time[] loop
    update public.shops set day_change_time = t, prev_day_change_time = null, day_change_switch_at = null where id = v_shop;
    foreach v_from in array array['2026-10-24 22:00Z', '2027-03-27 22:00Z']::timestamptz[] loop
      v_prev := null;
      for m in 0..360 loop
        v_cur := private.business_date(v_shop, v_from + m * interval '1 minute');
        if v_cur < v_prev then raise exception 'T3 % went back from % to % at %', t, v_prev, v_cur, v_from + m * interval '1 minute'; end if;
        v_prev := v_cur;
      end loop;
    end loop;
  end loop;
  update public.shops set day_change_time = '04:00', prev_day_change_time = null, day_change_switch_at = null where id = v_shop;
end $$;

-- T4 a missing time and 24:00 are refused by name
set local role authenticated;
do $$
declare t time; v_msg text;
begin
  foreach t in array array[null, '24:00']::time[] loop
    v_msg := null;
    begin
      perform public.set_day_change_time(current_setting('t.shop')::uuid, t);
    exception when invalid_parameter_value then v_msg := sqlerrm; end;
    if v_msg is distinct from 'bad_day_change_time' then raise exception 'T4 % answered %', t, v_msg; end if;
  end loop;
end $$;
reset role;

-- Phone d1 joins and signs in.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;
select public.join_shop(current_setting('t.code'), 'Ταμείο');
select set_config('t.token', public.staff_sign_in(current_setting('t.maria')::uuid, '123456') ->> 'token', true);
reset role;

-- T5 suggestions: at most 1000 lines, the newest ones, oldest first
insert into public.closings (shop_id, config_id, business_date, inputs, staff_id, device_user_id, idempotency_key, kind)
select current_setting('t.shop')::uuid, (select id from public.shop_configs where shop_id = current_setting('t.shop')::uuid),
       private.business_date(current_setting('t.shop')::uuid) - d,
       jsonb_build_object('schema', 2, 'counts', '{}'::jsonb, 'channelCents', '{}'::jsonb, 'expenses',
         (select jsonb_agg(jsonb_build_object('id', 'e' || n, 'description', 'D' || d || 'N' || n, 'cents', 100 + n,
                                              'addedBy', jsonb_build_object('kind', 'owner')) order by n) from generate_series(1, 15) n)),
       current_setting('t.maria')::uuid, '00000000-0000-0000-0000-0000000000d1', 'k' || d, 'staff'
  from generate_series(1, 100) d;
set local role authenticated;
do $$
declare v text[];
begin
  select array_agg(x.description) into v from public.expense_suggestion_data(current_setting('t.token')) x;
  if cardinality(v) <> 1000 then raise exception 'T5 % lines', cardinality(v); end if;
  if v[1000] <> 'D1N15' or v[999] <> 'D1N14' then raise exception 'T5 the newest line is not last: %', v[1000]; end if;
  if 'D67N5' = any (v) or not 'D67N6' = any (v) then raise exception 'T5 wrong lines were cut (first %)', v[1]; end if;
end $$;
reset role;

-- T6 the order of an expense line is bounded
do $$
declare v_meta jsonb := '{"removed":false,"addedBy":{"kind":"owner"}}';
begin
  if private.closing_field_ok('e:x', v_meta || '{"order":1798067162000}') is not true then raise exception 'T6 a clock value was refused'; end if;
  if private.closing_field_ok('e:x', v_meta || jsonb_build_object('order', repeat('9', 100)::numeric)) is not false then raise exception 'T6 a huge order passed'; end if;
end $$;

-- T7 a new PIN ends the cashier's session; the new PIN signs in again
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
select public.set_staff_pin(current_setting('t.maria')::uuid, '654321');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;
do $$ begin
  if public.get_open_closing(current_setting('t.token')) ->> 'error' is distinct from 'session_invalid' then raise exception 'T7 the old session still works'; end if;
  if (public.staff_sign_in(current_setting('t.maria')::uuid, '654321') ->> 'ok')::boolean is not true then raise exception 'T7 the new PIN was refused'; end if;
end $$;
reset role;

-- T8 «Νέος σύνδεσμος»: a new key, every device out, every session ended; the old key no longer joins
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
select set_config('t.new_code', public.owner_rotate_join_key(current_setting('t.shop')::uuid), true);
reset role;
do $$ begin
  if current_setting('t.new_code') = current_setting('t.code') then raise exception 'T8 same key'; end if;
  if exists (select 1 from public.devices where shop_id = current_setting('t.shop')::uuid) then raise exception 'T8 a device stayed'; end if;
  if exists (select 1 from public.staff_sessions where shop_id = current_setting('t.shop')::uuid and revoked_at is null) then raise exception 'T8 a session stayed'; end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;
do $$
declare v_msg text;
begin
  begin perform public.join_shop(current_setting('t.code'), ''); exception when invalid_parameter_value then v_msg := sqlerrm; end;
  if v_msg is distinct from 'invalid_code' then raise exception 'T8 old key answered %', v_msg; end if;
  perform public.join_shop(current_setting('t.new_code'), '');
end $$;
reset role;

-- T9 withdrawing an invite and removing a member forget the email, keep the name
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
select public.owner_invite_member(array[current_setting('t.shop')::uuid], 'm@test.local', 'Νίκος', 'manager');
do $$ begin
  perform public.owner_remove_member((select id from public.owner_list_members(current_setting('t.shop')::uuid)));
end $$;
reset role;
do $$ begin
  if (select count(*) from public.shop_members where shop_id = current_setting('t.shop')::uuid and email is null
        and display_name = 'Νίκος' and removed_at is not null) <> 1 then raise exception 'T9 email kept or row lost'; end if;
end $$;

-- T10 the re-created functions keep their grants
do $$
declare f text;
begin
  foreach f in array array['public.set_day_change_time(uuid,time)', 'public.expense_suggestion_data(text)', 'public.join_shop(text,text,boolean)',
                           'public.owner_rotate_join_key(uuid)', 'public.owner_remove_device(uuid)', 'public.set_staff_pin(uuid,text)',
                           'public.owner_remove_member(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') then raise exception 'T10 anon can execute %', f; end if;
    if not has_function_privilege('authenticated', f, 'execute') then raise exception 'T10 authenticated cannot execute %', f; end if;
  end loop;
  foreach f in array array['private.business_date(uuid,timestamptz)', 'private.closing_field_ok(text,jsonb)'] loop
    if has_function_privilege('authenticated', f, 'execute') then raise exception 'T10 clients can execute %', f; end if;
  end loop;
end $$;

rollback;
