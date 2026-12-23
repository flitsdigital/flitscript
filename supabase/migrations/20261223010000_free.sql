-- The app is free for now: the plan everyone starts on ('trial') no longer ends. Its limits stay, and so do the paid plans, for later.
update public.plans set name = 'Gratis' where id = 'trial';

-- Use is counted per workspace. Someone's second one, after deleting the first, starts with this month's minutes used up;
-- otherwise deleting and starting over would give endless minutes.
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
    raise exception 'Je hebt al een eigen werkruimte.' using errcode = 'P0001';
  end if;
  insert into public.used_trials (address_hash) values (public.trial_hash(me.email)) on conflict do nothing;
  first := found and me.trial_started_at is null;
  update public.profiles set trial_started_at = coalesce(trial_started_at, now()) where id = me.id;
  insert into public.workspaces (name, created_by, trial_ends_at)
    values (trim(workspace_name), me.id, case when first then now() + interval '14 days' else now() end) returning id into ws;
  insert into public.members (workspace_id, user_id, role) values (ws, me.id, 'owner');
  if not first then
    insert into public.usage_events (workspace_id, kind, seconds, user_id)
      select ws, 'transcription', p.minutes * 60, me.id from public.plans p where p.id = 'trial';
  end if;
  return ws;
end $$;

create or replace function public.workspace_usage(ws uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'userId', auth.uid(),
    'plan', w.plan_id,
    'active', coalesce(w.subscription_status, 'active') in ('active', 'trialing', 'past_due'),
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

-- Same as before, without the word subscription.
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
    raise exception 'Alle plekken in je werkruimte zijn bezet.' using errcode = 'P0001';
  end if;
  insert into public.invites (workspace_id, email, role) values (ws, address, invite_role)
    on conflict (workspace_id, email) do update set role = excluded.role, invited_by = auth.uid(), created_at = now(), expires_at = now() + interval '14 days'
    returning id into result;
  return result;
end $$;

create or replace function public.accept_invite(invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.invites;
begin
  select * into i from public.invites where id = invite and email = public.my_email() and expires_at > now();
  if i.id is null then raise exception 'Deze uitnodiging is verlopen of niet voor jou.' using errcode = 'P0001'; end if;
  perform 1 from public.workspaces where id = i.workspace_id for no key update;
  if (select count(*) from public.members where workspace_id = i.workspace_id and user_id <> auth.uid())
    >= (select p.seats from public.workspaces w join public.plans p on p.id = w.plan_id where w.id = i.workspace_id) then
    raise exception 'Alle plekken in deze werkruimte zijn bezet. Vraag de eigenaar om plek te maken.' using errcode = 'P0001';
  end if;
  delete from public.invites where id = i.id;
  if not found then raise exception 'Deze uitnodiging is verlopen of niet voor jou.' using errcode = 'P0001'; end if;
  insert into public.members (workspace_id, user_id, role) values (i.workspace_id, auth.uid(), i.role) on conflict do nothing;
  return i.workspace_id;
end $$;
