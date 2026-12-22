-- One trial per person, also after deleting a workspace: the clock starts at someone's first workspace and never again.
alter table public.profiles add column trial_started_at timestamptz;
update public.profiles p set trial_started_at = (select min(created_at) from public.workspaces w where w.created_by = p.id);

create or replace function public.create_workspace(workspace_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  started timestamptz;
begin
  if auth.uid() is null then raise exception 'Niet ingelogd.' using errcode = '42501'; end if;
  if exists (select 1 from public.workspaces where created_by = auth.uid() and plan_id = 'trial') then
    raise exception 'Je hebt al een werkruimte in de proefperiode.' using errcode = 'P0001';
  end if;
  update public.profiles set trial_started_at = coalesce(trial_started_at, now()) where id = auth.uid() returning trial_started_at into started;
  insert into public.workspaces (name, created_by, trial_ends_at) values (trim(workspace_name), auth.uid(), started + interval '14 days') returning id into ws;
  insert into public.members (workspace_id, user_id, role) values (ws, auth.uid(), 'owner');
  return ws;
end $$;
