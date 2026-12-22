-- Flitscript Studio: workspaces (tenants) with clients, videos, versions and exports.
-- Access model: every row belongs to a workspace; members of that workspace may use it, nobody else sees it exists.
-- Children carry `workspace_id` too, and composite foreign keys keep it equal to the parent's.

-- ---------------------------------------------------------------- plans and tenants

create table public.plans (
  id text primary key,
  name text not null,
  position int not null,
  price_cents int not null,
  seats int not null,
  -- Transcription minutes per calendar month.
  minutes int not null,
  storage_gb int not null,
  stripe_price_id text
);

insert into public.plans (id, name, position, price_cents, seats, minutes, storage_gb) values
  ('trial', 'Proefperiode', 0, 0, 3, 60, 20),
  ('solo', 'Solo', 1, 2900, 1, 300, 100),
  ('team', 'Team', 2, 7900, 5, 1000, 500),
  ('bureau', 'Bureau', 3, 19900, 20, 4000, 2000);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  plan_id text not null default 'trial' references public.plans,
  trial_ends_at timestamptz not null default now() + interval '14 days',
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  -- Mirrors Stripe: active, past_due, canceled...; null while on trial.
  subscription_status text,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null,
  name text not null default '' check (length(name) <= 80)
);

create table public.members (
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  role text not null default 'editor' check (role in ('owner', 'editor')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index members_user_idx on public.members (user_id);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  email text not null check (email = lower(trim(email)) and email like '%_@_%'),
  role text not null default 'editor' check (role in ('owner', 'editor')),
  invited_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  unique (workspace_id, email)
);

-- Security definer: reads `members` without going through its own policy, which would recurse.
create function public.my_workspaces() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select workspace_id from public.members where user_id = (select auth.uid())
$$;
create function public.my_owned_workspaces() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select workspace_id from public.members where user_id = (select auth.uid()) and role = 'owner'
$$;
create function public.my_email() returns text
language sql stable set search_path = '' as $$
  select lower(auth.jwt() ->> 'email')
$$;

-- A profile for every account. The display name starts as the part before the @.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, lower(coalesce(new.email, '')), initcap(split_part(split_part(coalesce(new.email, ''), '@', 1), '.', 1)))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create function public.handle_user_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = lower(coalesce(new.email, '')) where id = new.id;
  return new;
end $$;
create trigger on_auth_user_email after update of email on auth.users for each row execute function public.handle_user_email();

-- ---------------------------------------------------------------- content

alter table public.clients
  add column workspace_id uuid references public.workspaces on delete cascade,
  add column color text not null default '#FF8A5B' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  add column default_style_id uuid;

create table public.glossary_terms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  term text not null check (length(trim(term)) between 1 and 49),
  created_at timestamptz not null default now()
);
create unique index glossary_terms_unique on public.glossary_terms (client_id, lower(term));

create table public.caption_styles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 80),
  config jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create index caption_styles_client_idx on public.caption_styles (client_id);

create table public.media_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  type text not null check (type in ('image', 'video', 'audio', 'font')),
  name text not null check (length(trim(name)) between 1 and 200),
  r2_key text not null unique,
  size bigint not null check (size >= 0),
  created_at timestamptz not null default now()
);
create index media_items_client_idx on public.media_items (client_id);

create table public.videos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  title text not null check (length(trim(title)) between 1 and 200),
  status text not null default 'uploading' check (status in ('uploading', 'processing', 'transcribing', 'ready', 'error')),
  progress real not null default 0,
  error text,
  thumb_key text,
  duration double precision not null default 0,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create index videos_client_idx on public.videos (client_id, created_at desc);
create index videos_workspace_idx on public.videos (workspace_id, updated_at desc);

create table public.clips (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  video_id uuid not null,
  position int not null default 0,
  name text not null,
  size bigint not null check (size >= 0),
  original_key text,
  proxy_key text,
  -- The browser reads the light copy in ranges and has to know where it ends.
  proxy_size bigint not null default 0 check (proxy_size >= 0),
  -- Filmstrip and waveform for the timeline, so opening a video doesn't decode it first.
  strip_key text,
  meta jsonb not null,
  fingerprint jsonb not null,
  created_at timestamptz not null default now()
);
create index clips_video_idx on public.clips (video_id, position);

create table public.transcripts (
  video_id uuid primary key,
  workspace_id uuid not null,
  words jsonb not null default '[]',
  search_text text not null default '',
  rev int not null default 1,
  updated_at timestamptz not null default now()
);

create table public.versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  video_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 80),
  position int not null default 0,
  format text not null default '9:16' check (format in ('9:16', '1:1', '4:5', '16:9')),
  caption_style_id uuid,
  link_cuts boolean not null default false,
  edit jsonb not null,
  -- Length after cuts, for lists that don't load `edit`.
  duration double precision not null default 0,
  rev int not null default 1,
  updated_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create index versions_video_idx on public.versions (video_id, position);
create index versions_recent_idx on public.versions (workspace_id, updated_at desc);
create index versions_style_idx on public.versions (caption_style_id);

create table public.version_snapshots (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  version_id uuid not null,
  data jsonb not null,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index version_snapshots_idx on public.version_snapshots (version_id, created_at desc);

create table public.exports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  version_id uuid not null,
  title text not null,
  settings jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'error', 'canceled')),
  progress real not null default 0,
  error text,
  file_name text not null,
  r2_key text,
  size bigint not null default 0,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index exports_workspace_idx on public.exports (workspace_id, created_at desc);

-- Metered use: seconds of transcription, and one row of 0 seconds per spelling check. Written only by `record_usage`.
create table public.usage_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces on delete cascade,
  kind text not null check (kind in ('transcription', 'refine')),
  seconds double precision not null check (seconds >= 0),
  user_id uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index usage_events_idx on public.usage_events (workspace_id, created_at);

-- ---------------------------------------------------------------- data from before workspaces

do $$
declare ws uuid;
begin
  insert into public.profiles (id, email, name)
    select id, lower(coalesce(email, '')), initcap(split_part(split_part(coalesce(email, ''), '@', 1), '.', 1)) from auth.users
    on conflict (id) do nothing;
  if exists (select 1 from public.clients) or exists (select 1 from public.profiles where email like '%@flitsdigital.nl') then
    insert into public.workspaces (name, plan_id) values ('Flits Digital', 'bureau') returning id into ws;
    insert into public.members (workspace_id, user_id, role) select ws, id, 'owner' from public.profiles where email like '%@flitsdigital.nl';
    update public.clients set workspace_id = ws;
    insert into public.glossary_terms (workspace_id, client_id, term)
      select distinct on (c.id, lower(trim(t))) ws, c.id, trim(t) from public.clients c, unnest(c.glossary) t
      where length(trim(t)) between 1 and 49;
  end if;
end $$;

alter table public.clients
  alter column workspace_id set not null,
  add constraint clients_id_workspace unique (id, workspace_id);
create index clients_workspace_idx on public.clients (workspace_id);

-- ---------------------------------------------------------------- parents and children share a workspace

alter table public.glossary_terms add foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade;
alter table public.caption_styles add foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade;
alter table public.media_items add foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade;
alter table public.videos add foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade;
alter table public.clips add foreign key (video_id, workspace_id) references public.videos (id, workspace_id) on delete cascade;
alter table public.transcripts add foreign key (video_id, workspace_id) references public.videos (id, workspace_id) on delete cascade;
alter table public.versions add foreign key (video_id, workspace_id) references public.videos (id, workspace_id) on delete cascade;
alter table public.versions add foreign key (caption_style_id, workspace_id) references public.caption_styles (id, workspace_id) on delete set null (caption_style_id);
alter table public.clients add foreign key (default_style_id, workspace_id) references public.caption_styles (id, workspace_id) on delete set null (default_style_id);
alter table public.version_snapshots add foreign key (version_id, workspace_id) references public.versions (id, workspace_id) on delete cascade;
alter table public.exports add foreign key (version_id, workspace_id) references public.versions (id, workspace_id) on delete cascade;

-- ---------------------------------------------------------------- triggers

-- `rev` counts saves. Clients save with `where rev = <the one I loaded>`, so a stale tab updates nothing instead of overwriting.
create function public.bump_rev() returns trigger language plpgsql set search_path = '' as $$
begin
  new.rev = old.rev + 1;
  new.updated_at = now();
  return new;
end $$;
create trigger transcripts_rev before update on public.transcripts for each row execute function public.bump_rev();
create trigger versions_rev before update on public.versions for each row execute function public.bump_rev();
create trigger caption_styles_updated_at before update on public.caption_styles for each row execute function public.set_updated_at();
create trigger videos_updated_at before update on public.videos for each row execute function public.set_updated_at();
create trigger exports_updated_at before update on public.exports for each row execute function public.set_updated_at();

-- A workspace always keeps an owner.
create function public.keep_an_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner')
    and exists (select 1 from public.workspaces where id = old.workspace_id)
    and not exists (select 1 from public.members where workspace_id = old.workspace_id and role = 'owner' and user_id <> old.user_id) then
    raise exception 'Een werkruimte heeft altijd minstens één eigenaar.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger members_keep_owner before update or delete on public.members for each row execute function public.keep_an_owner();

-- ---------------------------------------------------------------- row level security

alter table public.plans enable row level security;
alter table public.workspaces enable row level security;
alter table public.profiles enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.glossary_terms enable row level security;
alter table public.caption_styles enable row level security;
alter table public.media_items enable row level security;
alter table public.videos enable row level security;
alter table public.clips enable row level security;
alter table public.transcripts enable row level security;
alter table public.versions enable row level security;
alter table public.version_snapshots enable row level security;
alter table public.exports enable row level security;
alter table public.usage_events enable row level security;

create policy "plans are public" on public.plans for select to anon, authenticated using (true);

create policy "members see their workspace" on public.workspaces for select to authenticated using (id in (select public.my_workspaces()));
create policy "owners rename their workspace" on public.workspaces for update to authenticated
  using (id in (select public.my_owned_workspaces())) with check (id in (select public.my_owned_workspaces()));
-- Plan and billing columns are written by the server only.
revoke insert, update, delete on public.workspaces from anon, authenticated;
grant update (name) on public.workspaces to authenticated;

create policy "see yourself and your colleagues" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or id in (select user_id from public.members where workspace_id in (select public.my_workspaces())));
create policy "change your own name" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (name) on public.profiles to authenticated;

create policy "members see members" on public.members for select to authenticated using (workspace_id in (select public.my_workspaces()));
create policy "owners change roles" on public.members for update to authenticated
  using (workspace_id in (select public.my_owned_workspaces())) with check (workspace_id in (select public.my_owned_workspaces()));
create policy "owners remove members, everyone may leave" on public.members for delete to authenticated
  using (workspace_id in (select public.my_owned_workspaces()) or user_id = (select auth.uid()));
revoke insert, update on public.members from anon, authenticated;
grant update (role) on public.members to authenticated;

create policy "members and the invitee see invites" on public.invites for select to authenticated
  using (workspace_id in (select public.my_workspaces()) or email = (select public.my_email()));
create policy "owners and the invitee remove invites" on public.invites for delete to authenticated
  using (workspace_id in (select public.my_owned_workspaces()) or email = (select public.my_email()));
revoke insert, update on public.invites from anon, authenticated;

drop policy "team members manage clients" on public.clients;
do $$
declare t text;
begin
  foreach t in array array['clients', 'glossary_terms', 'caption_styles', 'media_items', 'videos', 'clips', 'transcripts', 'versions', 'version_snapshots', 'exports'] loop
    execute format(
      'create policy "members use workspace rows" on public.%I for all to authenticated using (workspace_id in (select public.my_workspaces())) with check (workspace_id in (select public.my_workspaces()))', t);
  end loop;
end $$;

create policy "members see usage" on public.usage_events for select to authenticated using (workspace_id in (select public.my_workspaces()));
revoke insert, update, delete on public.usage_events from anon, authenticated;

-- ---------------------------------------------------------------- functions the app calls

create function public.create_workspace(workspace_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  if auth.uid() is null then raise exception 'Niet ingelogd.' using errcode = '42501'; end if;
  -- One free trial per person: extra workspaces would otherwise be an endless trial.
  if exists (select 1 from public.workspaces where created_by = auth.uid() and plan_id = 'trial') then
    raise exception 'Je hebt al een werkruimte in de proefperiode.' using errcode = 'P0001';
  end if;
  insert into public.workspaces (name, created_by) values (trim(workspace_name), auth.uid()) returning id into ws;
  insert into public.members (workspace_id, user_id, role) values (ws, auth.uid(), 'owner');
  return ws;
end $$;

-- Current limits and use of a workspace. Null for non-members.
create function public.workspace_usage(ws uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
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
    'bytesUsed', coalesce((select sum(size + proxy_size) from public.clips c where c.workspace_id = w.id), 0)
      + coalesce((select sum(size) from public.media_items m where m.workspace_id = w.id), 0)
      + coalesce((select sum(size) from public.exports e where e.workspace_id = w.id and e.r2_key is not null), 0)
  )
  from public.workspaces w join public.plans p on p.id = w.plan_id
  where w.id = ws and ws in (select public.my_workspaces())
$$;

create function public.record_usage(ws uuid, used_seconds double precision, used_for text default 'transcription') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if ws not in (select public.my_workspaces()) then raise exception 'Geen toegang.' using errcode = '42501'; end if;
  insert into public.usage_events (workspace_id, kind, seconds, user_id) values (ws, used_for, greatest(used_seconds, 0), auth.uid());
end $$;

create function public.invite_member(ws uuid, invite_email text, invite_role text default 'editor') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  address text := lower(trim(invite_email));
  usage jsonb := public.workspace_usage(ws);
  result uuid;
begin
  if ws not in (select public.my_owned_workspaces()) then raise exception 'Alleen een eigenaar kan mensen uitnodigen.' using errcode = '42501'; end if;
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

-- Invites for the signed-in address, with the workspace name (which the invitee can't read yet).
create function public.my_invites() returns table (id uuid, workspace_name text, invited_by text)
language sql stable security definer set search_path = '' as $$
  select i.id, w.name, coalesce(nullif(p.name, ''), p.email)
  from public.invites i join public.workspaces w on w.id = i.workspace_id left join public.profiles p on p.id = i.invited_by
  where i.email = public.my_email() and i.expires_at > now()
$$;

create function public.accept_invite(invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.invites;
begin
  delete from public.invites where id = invite and email = public.my_email() and expires_at > now() returning * into i;
  if i.id is null then raise exception 'Deze uitnodiging is verlopen of niet voor jou.' using errcode = 'P0001'; end if;
  insert into public.members (workspace_id, user_id, role) values (i.workspace_id, auth.uid(), i.role) on conflict do nothing;
  return i.workspace_id;
end $$;

-- Clients, videos and spoken text in one list. Runs as the caller, so RLS applies.
create function public.search_workspace(ws uuid, query text)
returns table (kind text, id uuid, title text, subtitle text, snippet text, version_id uuid, color text, thumb_key text)
language sql stable set search_path = '' as $$
  with q as (select '%' || replace(replace(replace(trim(query), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern, lower(trim(query)) as needle)
  (select 'client', c.id, c.name, null::text, null::text, null::uuid, c.color, null::text
   from public.clients c, q where c.workspace_id = ws and c.name ilike q.pattern order by c.name limit 5)
  union all
  (select 'video', v.id, v.title, c.name, null, (select x.id from public.versions x where x.video_id = v.id order by x.updated_at desc limit 1), c.color, v.thumb_key
   from public.videos v join public.clients c on c.id = v.client_id, q
   where v.workspace_id = ws and v.title ilike q.pattern order by v.updated_at desc limit 8)
  union all
  (select 'spoken', v.id, v.title, c.name,
     substr(t.search_text, greatest(1, position(q.needle in lower(t.search_text)) - 40), 120),
     (select x.id from public.versions x where x.video_id = v.id order by x.updated_at desc limit 1), c.color, v.thumb_key
   from public.transcripts t join public.videos v on v.id = t.video_id join public.clients c on c.id = v.client_id, q
   where t.workspace_id = ws and length(q.needle) >= 2 and t.search_text ilike q.pattern order by v.updated_at desc limit 8)
$$;

-- Functions are callable by everyone unless revoked.
revoke execute on function public.create_workspace, public.workspace_usage, public.record_usage, public.invite_member, public.my_invites,
  public.accept_invite, public.search_workspace, public.my_workspaces, public.my_owned_workspaces, public.my_email from public, anon;
grant execute on function public.create_workspace, public.workspace_usage, public.record_usage, public.invite_member, public.my_invites,
  public.accept_invite, public.search_workspace, public.my_workspaces, public.my_owned_workspaces, public.my_email to authenticated;
revoke execute on function public.handle_new_user, public.handle_user_email, public.keep_an_owner from public, anon, authenticated;
