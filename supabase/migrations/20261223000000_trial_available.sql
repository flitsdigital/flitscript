-- For the welcome screen: only promise a trial to someone who will get one. Same rule as create_workspace.
create function public.trial_available() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.trial_started_at is null
      and not exists (select 1 from public.used_trials t where t.address_hash = public.trial_hash(p.email))
  )
$$;
revoke execute on function public.trial_available from public, anon;
grant execute on function public.trial_available to authenticated;
