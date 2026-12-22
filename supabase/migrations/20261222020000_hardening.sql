-- Limits that hold when someone skips the app and talks to the API directly.

-- ---------------------------------------------------------------- sign-in

-- People sign in with a code. A password could only be planted: register someone else's address with a password,
-- wait until they confirm it with their code, and walk in.
create function public.no_passwords() returns trigger language plpgsql set search_path = '' as $$
begin
  new.encrypted_password = '';
  return new;
end $$;
create trigger no_passwords before insert or update of encrypted_password on auth.users for each row execute function public.no_passwords();
update auth.users set encrypted_password = '' where encrypted_password <> '';
revoke execute on function public.no_passwords from public, anon, authenticated;

-- The token keeps the old address for up to an hour after a change; the account itself does not.
create or replace function public.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(email) from auth.users where id = (select auth.uid())
$$;

-- ---------------------------------------------------------------- one trial per person

-- Which addresses had a trial, also after the account is gone. A hash, so the address itself is not kept.
create table public.used_trials (
  address_hash text primary key,
  started_at timestamptz not null default now()
);
alter table public.used_trials enable row level security;
revoke all on public.used_trials from anon, authenticated;

-- anna+test@bureau.nl is the same person as anna@bureau.nl.
create function public.trial_hash(address text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(regexp_replace(lower(trim(address)), '\+[^@]*@', '@'), 'UTF8')), 'hex')
$$;
revoke execute on function public.trial_hash from public, anon, authenticated;
insert into public.used_trials (address_hash, started_at)
  select public.trial_hash(email), min(trial_started_at) from public.profiles where trial_started_at is not null group by 1;

-- The first workspace gets the trial. A later one starts without: use is counted per workspace, so a new one would be 60 fresh minutes.
create or replace function public.create_workspace(workspace_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  ws uuid;
  first boolean;
begin
  -- The lock makes two requests at the same moment wait for each other.
  select * into me from public.profiles where id = auth.uid() for update;
  if me.id is null then raise exception 'Niet ingelogd.' using errcode = '42501'; end if;
  if exists (select 1 from public.workspaces where created_by = me.id and plan_id = 'trial') then
    raise exception 'Je hebt al een werkruimte in de proefperiode.' using errcode = 'P0001';
  end if;
  insert into public.used_trials (address_hash) values (public.trial_hash(me.email)) on conflict do nothing;
  first := found and me.trial_started_at is null;
  update public.profiles set trial_started_at = coalesce(trial_started_at, now()) where id = me.id;
  insert into public.workspaces (name, created_by, trial_ends_at)
    values (trim(workspace_name), me.id, case when first then now() + interval '14 days' else now() end) returning id into ws;
  insert into public.members (workspace_id, user_id, role) values (ws, me.id, 'owner');
  return ws;
end $$;

-- ---------------------------------------------------------------- stored files

-- What the bucket holds, or is about to. Written by the server only: sizes in the content tables come from the browser.
create table public.stored_files (
  key text collate "C" primary key,
  workspace_id uuid not null references public.workspaces on delete cascade,
  size bigint not null check (size >= 0),
  created_at timestamptz not null default now()
);
create index stored_files_workspace_idx on public.stored_files (workspace_id);
alter table public.stored_files enable row level security;
revoke all on public.stored_files from anon, authenticated;
insert into public.stored_files (key, workspace_id, size)
  select original_key, workspace_id, size from public.clips where original_key is not null
  union all select proxy_key, workspace_id, proxy_size from public.clips where proxy_key is not null
  union all select r2_key, workspace_id, size from public.media_items
  union all select r2_key, workspace_id, greatest(size, 0) from public.exports where r2_key is not null
  on conflict do nothing;

-- Books room for a file before its upload link exists. False when it does not fit.
create function public.reserve_file(ws uuid, file_key text, file_size bigint) returns boolean
language plpgsql set search_path = '' as $$
declare
  room bigint;
  taken bigint;
  before bigint;
begin
  -- One at a time per workspace, or uploads started together would all see the same free space.
  perform 1 from public.workspaces where id = ws for no key update;
  select p.storage_gb::bigint * 1000000000 into room from public.workspaces w join public.plans p on p.id = w.plan_id where w.id = ws;
  if room is null then return false; end if;
  select coalesce(sum(size) filter (where key <> file_key), 0), coalesce(max(size) filter (where key = file_key), 0) into taken, before
    from public.stored_files where workspace_id = ws;
  -- The larger of the two: an earlier upload under this name may still be there.
  if taken + greatest(file_size, before) > room then return false; end if;
  insert into public.stored_files (key, workspace_id, size) values (file_key, ws, file_size)
    on conflict (key) do update set size = greatest(excluded.size, public.stored_files.size), created_at = now();
  return true;
end $$;

create function public.forget_files(ws uuid, keys text[], prefixes text[]) returns void
language sql set search_path = '' as $$
  delete from public.stored_files where workspace_id = ws
    and (key = any (keys) or exists (select 1 from unnest(prefixes) p where starts_with(stored_files.key, p)))
$$;

-- Compares one page of the bucket with the administration. `files` is [{key, size, old}], everything in the bucket after
-- `after` up to and including `upto` (null: to the end). Returns the keys that may go: old enough to have a row by now,
-- while their video, media item or whole workspace no longer exists.
create function public.reconcile_files(files jsonb, after text, upto text) returns setof text
language plpgsql set search_path = '' as $$
begin
  return query
    with f as (
      select x ->> 'key' as key, (x ->> 'size')::bigint as size, (x ->> 'old')::boolean as old,
        split_part(x ->> 'key', '/', 1)::uuid as ws, split_part(x ->> 'key', '/', 2) as kind, split_part(x ->> 'key', '/', 3)::uuid as parent
      from jsonb_array_elements(files) x
      -- Anything the app did not put there is left alone.
      where x ->> 'key' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[vm]/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[^/]+$'
    ), checked as (
      select f.*, case when f.kind = 'v'
        then exists (select 1 from public.videos v where v.id = f.parent and v.workspace_id = f.ws)
        else exists (select 1 from public.media_items m where m.id = f.parent and m.workspace_id = f.ws) end as wanted
      from f
    ), sized as (
      insert into public.stored_files (key, workspace_id, size) select c.key, c.ws, c.size from checked c where c.wanted
      on conflict (key) do update set size = excluded.size where public.stored_files.size <> excluded.size
    )
    select c.key from checked c where c.old and not c.wanted;
  -- Booked but never arrived. An unfinished upload can be resumed for a week.
  delete from public.stored_files s
    where s.key > after collate "C" and (upto is null or s.key <= upto collate "C") and s.created_at < now() - interval '8 days'
      and not exists (select 1 from jsonb_array_elements(files) x where x ->> 'key' = s.key);
end $$;

-- ---------------------------------------------------------------- metered use

drop function public.record_usage;
alter table public.usage_events add constraint usage_events_seconds_sane check (seconds <= 100000); -- also refuses NaN, which sorts above every number

-- Charges before the paid service is called, so requests at the same moment can't share the last minutes. Null when it does not fit.
create function public.charge_usage(ws uuid, who uuid, used_for text, used_seconds double precision) returns bigint
language plpgsql set search_path = '' as $$
declare
  minutes int;
  seconds_used double precision;
  refines int;
  charge bigint;
begin
  perform 1 from public.workspaces where id = ws for no key update;
  select p.minutes into minutes from public.workspaces w join public.plans p on p.id = w.plan_id where w.id = ws;
  select coalesce(sum(seconds), 0), count(*) filter (where kind = 'refine') into seconds_used, refines
    from public.usage_events where workspace_id = ws and created_at >= date_trunc('month', now());
  if minutes is null or seconds_used + used_seconds > minutes * 60 or (used_for = 'refine' and refines >= minutes) then return null; end if;
  insert into public.usage_events (workspace_id, kind, seconds, user_id) values (ws, used_for, used_seconds, who) returning id into charge;
  return charge;
end $$;

create or replace function public.workspace_usage(ws uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'userId', auth.uid(),
    'plan', w.plan_id,
    'active', case when w.plan_id = 'trial' then w.trial_ends_at > now() else coalesce(w.subscription_status, 'active') in ('active', 'trialing', 'past_due') end,
    'trialEndsAt', w.trial_ends_at,
    'status', w.subscription_status,
    'seats', p.seats,
    'seatsUsed', (select count(*) from public.members m where m.workspace_id = w.id) + (select count(*) from public.invites i where i.workspace_id = w.id and i.expires_at > now()),
    'secondsLimit', p.minutes * 60,
    'secondsUsed', coalesce((select sum(u.seconds) from public.usage_events u where u.workspace_id = w.id and u.created_at >= date_trunc('month', now())), 0),
    'refinesLimit', p.minutes,
    'refinesUsed', (select count(*) from public.usage_events u where u.workspace_id = w.id and u.kind = 'refine' and u.created_at >= date_trunc('month', now())),
    'bytesLimit', p.storage_gb::bigint * 1000000000,
    'bytesUsed', coalesce((select sum(f.size) from public.stored_files f where f.workspace_id = w.id), 0)
  )
  from public.workspaces w join public.plans p on p.id = w.plan_id
  where w.id = ws and ws in (select public.my_workspaces())
$$;

-- ---------------------------------------------------------------- members

create or replace function public.invite_member(ws uuid, invite_email text, invite_role text default 'editor') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  address text := lower(trim(invite_email));
  usage jsonb;
  result uuid;
begin
  if ws not in (select public.my_owned_workspaces()) then raise exception 'Alleen een eigenaar kan mensen uitnodigen.' using errcode = '42501'; end if;
  perform 1 from public.workspaces where id = ws for no key update;
  usage := public.workspace_usage(ws);
  if exists (select 1 from public.members m join public.profiles p on p.id = m.user_id where m.workspace_id = ws and p.email = address) then
    raise exception 'Deze persoon zit al in je werkruimte.' using errcode = 'P0001';
  end if;
  if (usage ->> 'seatsUsed')::int >= (usage ->> 'seats')::int
    and not exists (select 1 from public.invites where workspace_id = ws and email = address and expires_at > now()) then
    raise exception 'Alle plekken in je abonnement zijn bezet.' using errcode = 'P0001';
  end if;
  insert into public.invites (workspace_id, email, role) values (ws, address, invite_role)
    on conflict (workspace_id, email) do update set role = excluded.role, invited_by = auth.uid(), created_at = now(), expires_at = now() + interval '14 days'
    returning id into result;
  return result;
end $$;

-- Checks the seats again: the plan may have become smaller since the invite.
create or replace function public.accept_invite(invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.invites;
begin
  select * into i from public.invites where id = invite and email = public.my_email() and expires_at > now();
  if i.id is null then raise exception 'Deze uitnodiging is verlopen of niet voor jou.' using errcode = 'P0001'; end if;
  perform 1 from public.workspaces where id = i.workspace_id for no key update;
  if (select count(*) from public.members where workspace_id = i.workspace_id and user_id <> auth.uid())
    >= (select p.seats from public.workspaces w join public.plans p on p.id = w.plan_id where w.id = i.workspace_id) then
    raise exception 'Alle plekken in deze werkruimte zijn bezet. Vraag de eigenaar om een groter abonnement.' using errcode = 'P0001';
  end if;
  delete from public.invites where id = i.id;
  if not found then raise exception 'Deze uitnodiging is verlopen of niet voor jou.' using errcode = 'P0001'; end if;
  insert into public.members (workspace_id, user_id, role) values (i.workspace_id, auth.uid(), i.role) on conflict do nothing;
  return i.workspace_id;
end $$;

-- With a lock, so two owners who leave at the same moment don't both count on the other.
create or replace function public.keep_an_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    perform 1 from public.workspaces where id = old.workspace_id for no key update;
    if found and not exists (select 1 from public.members where workspace_id = old.workspace_id and role = 'owner' and user_id <> old.user_id) then
      raise exception 'Een werkruimte heeft altijd minstens één eigenaar.' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- ---------------------------------------------------------------- no oversized rows

-- Far above real use (half an hour of speech is about 1 MB of words); keeps one workspace from filling the database of all.
alter table public.transcripts add constraint transcripts_size check (pg_column_size(words) <= 4000000 and length(search_text) <= 1000000);
alter table public.versions add constraint versions_size check (pg_column_size(edit) <= 2000000);
alter table public.version_snapshots add constraint version_snapshots_size check (pg_column_size(data) <= 2000000);
alter table public.caption_styles add constraint caption_styles_size check (pg_column_size(config) <= 65536);
alter table public.clips add constraint clips_size check (pg_column_size(meta) <= 65536 and pg_column_size(fingerprint) <= 65536 and length(name) <= 500
  and length(original_key) <= 400 and length(proxy_key) <= 400 and length(strip_key) <= 400);
alter table public.videos add constraint videos_size check (length(error) <= 10000 and length(thumb_key) <= 400);
alter table public.media_items add constraint media_items_size check (length(r2_key) <= 400);
alter table public.exports add constraint exports_size check (pg_column_size(settings) <= 65536 and length(title) <= 1000 and length(file_name) <= 500 and length(error) <= 10000 and length(r2_key) <= 400);

-- The app shows the last 50.
create function public.trim_snapshots() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.version_snapshots where version_id = new.version_id
    and id not in (select id from public.version_snapshots where version_id = new.version_id order by created_at desc limit 50);
  return null;
end $$;
create trigger version_snapshots_trim after insert on public.version_snapshots for each row execute function public.trim_snapshots();

-- ---------------------------------------------------------------- who may call and touch what

revoke execute on function public.reserve_file, public.forget_files, public.reconcile_files, public.charge_usage, public.trim_snapshots from public, anon, authenticated;
grant execute on function public.reserve_file, public.forget_files, public.reconcile_files, public.charge_usage to service_role;

-- Written out, because newer Supabase projects no longer open new tables to the API by themselves. Row level security decides which rows.
grant select on public.plans to anon, authenticated;
grant select on public.workspaces, public.profiles, public.members, public.invites, public.usage_events to authenticated;
grant delete on public.members, public.invites to authenticated;
grant select, insert, update, delete on public.clients, public.glossary_terms, public.caption_styles, public.media_items, public.videos, public.clips,
  public.transcripts, public.versions, public.version_snapshots, public.exports to authenticated;
grant select, insert, update, delete on public.plans, public.workspaces, public.profiles, public.members, public.invites, public.usage_events, public.stored_files,
  public.clients, public.videos, public.clips, public.media_items, public.exports to service_role;
