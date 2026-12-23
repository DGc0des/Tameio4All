-- What the migrations need from a Supabase project, for a throwaway local Postgres (npm run test:db). Never applied to
-- a real project. Only the parts the migrations and tests touch: auth, realtime, cron, and Supabase's default grants
-- (new objects in public start granted to anon/authenticated, which is why migrations revoke explicitly).
do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if; end $$;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if; end $$;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if; end $$;
create schema extensions; create extension pgcrypto schema extensions;
create schema auth; grant usage on schema auth to anon, authenticated, service_role;
create table auth.users(instance_id uuid, id uuid primary key, aud varchar(255), role varchar(255), email varchar(255), encrypted_password varchar(255), email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz, last_sign_in_at timestamptz, is_anonymous boolean not null default false);
create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz, updated_at timestamptz, refreshed_at timestamp, not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
create function auth.role() returns text language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') $$;
create schema realtime; grant usage on schema realtime to anon, authenticated, service_role;
create table realtime.messages(topic text not null, extension text not null, payload jsonb, event text, private boolean default false, updated_at timestamp not null default now(), inserted_at timestamp not null default now(), id uuid not null default gen_random_uuid(), primary key(id, inserted_at)) partition by range (inserted_at);
create table realtime.messages_all partition of realtime.messages for values from ('2020-01-01') to ('2040-01-01');
alter table realtime.messages enable row level security;
grant select, insert, update on realtime.messages to anon, authenticated, service_role;
create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '')::text $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as $$
begin perform set_config('realtime.topic', topic, true);
 insert into realtime.messages(payload,event,topic,private,extension) values (payload,event,topic,private,'broadcast');
exception when others then raise warning 'ErrorSendingBroadcastMessage: %', sqlerrm; end $$;
create schema cron;
create table cron.job(jobid bigint generated always as identity primary key, jobname text unique, schedule text, command text, active boolean default true, nodename text default 'localhost', username text default current_user, database text default current_database());
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ insert into cron.job(jobname,schedule,command) values ($1,$2,$3) on conflict (jobname) do update set schedule=excluded.schedule, command=excluded.command returning jobid $$;
create function cron.unschedule(job_name text) returns boolean language sql as $$ delete from cron.job where jobname=$1 returning true $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
