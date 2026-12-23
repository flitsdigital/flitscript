-- Two agencies that must never see or touch each other's rows. Run with `supabase test db`.
begin;
select plan(55);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'anna.berg@een.test'),
  ('00000000-0000-0000-0000-00000000000b', 'bas@twee.test'),
  ('00000000-0000-0000-0000-00000000000c', 'cas@een.test');

create function pg_temp.act_as(id text, email text) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claims', json_build_object('sub', id, 'email', email, 'role', 'authenticated')::text, true)
$$;
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, service_role;

select is((select name from public.profiles where email = 'anna.berg@een.test'), 'Anna', 'a profile appears with a readable name');

-- Agency one
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a', 'anna.berg@een.test');
select ok(public.trial_available(), 'someone new is offered a trial');
insert into ids select 'ws1', public.create_workspace('Bureau Een');
select ok(not public.trial_available(), 'and only once');
select throws_ok($$select public.create_workspace('Nog een proef')$$, 'P0001', null, 'one trial per person');
insert into public.clients (id, workspace_id, name) select '10000000-0000-0000-0000-000000000001', id, 'Klant Een' from ids where name = 'ws1';
insert into public.caption_styles (id, workspace_id, client_id, name, config) select '20000000-0000-0000-0000-000000000001', id, '10000000-0000-0000-0000-000000000001', 'Bold', '{}' from ids where name = 'ws1';
insert into public.videos (id, workspace_id, client_id, title) select '30000000-0000-0000-0000-000000000001', id, '10000000-0000-0000-0000-000000000001', '100% motor' from ids where name = 'ws1';
insert into public.transcripts (video_id, workspace_id, search_text) select '30000000-0000-0000-0000-000000000001', id, 'Laat Booton je APK doen' from ids where name = 'ws1';
insert into public.versions (id, workspace_id, video_id, name, edit, caption_style_id) select '40000000-0000-0000-0000-000000000001', id, '30000000-0000-0000-0000-000000000001', 'Lang', '{}', '20000000-0000-0000-0000-000000000001' from ids where name = 'ws1';
select is((select count(*)::int from public.clients), 1, 'the owner sees the client');
select throws_ok($$update public.workspaces set plan_id = 'bureau'$$, '42501', null, 'nobody upgrades their own plan');
select throws_ok($$insert into public.usage_events (workspace_id, kind, seconds) select id, 'transcription', 1 from ids$$, '42501', null, 'usage is not written directly');
select lives_ok($$update public.workspaces set name = 'Bureau 1'$$, 'an owner renames the workspace');
select is((select kind from public.search_workspace((select id from ids where name = 'ws1'), 'booton')), 'spoken', 'search finds spoken text');
select is((select count(*)::int from public.search_workspace((select id from ids where name = 'ws1'), '%')), 1, 'a percent sign is a character, not a wildcard');

-- Saving with an old rev changes nothing
update public.versions set name = 'Lang 2' where rev = 1;
select is((select rev from public.versions), 2, 'a save bumps rev');
with stale as (update public.versions set name = 'Oud' where rev = 1 returning 1) select is((select count(*)::int from stale), 0, 'a stale save touches no row');

-- Agency two
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b', 'bas@twee.test');
insert into ids select 'ws2', public.create_workspace('Bureau Twee');
select is((select count(*)::int from public.workspaces), 1, 'only your own workspace');
select is((select count(*)::int from public.clients) + (select count(*)::int from public.videos) + (select count(*)::int from public.transcripts) + (select count(*)::int from public.versions) + (select count(*)::int from public.caption_styles), 0, 'nothing of the other agency');
select is((select count(*)::int from public.profiles), 1, 'no strangers in profiles');
select throws_ok($$insert into public.clients (workspace_id, name) select id, 'Inbraak' from ids where name = 'ws1'$$, '42501', null, 'no insert into another workspace');
select throws_ok($$insert into public.videos (workspace_id, client_id, title) select id, '10000000-0000-0000-0000-000000000001', 'Inbraak' from ids where name = 'ws2'$$, '23503', null, 'no video under another agency''s client');
select is(public.workspace_usage((select id from ids where name = 'ws1')), null, 'no usage of another workspace');
select throws_ok($$select public.charge_usage((select id from ids where name = 'ws2'), null, 'transcription', 60)$$, '42501', null, 'only the server charges use');
select throws_ok($$select public.reserve_file((select id from ids where name = 'ws2'), 'x', 1)$$, '42501', null, 'only the server books storage');
select throws_ok($$insert into public.stored_files (key, workspace_id, size) select 'x', id, 0 from ids where name = 'ws2'$$, '42501', null, 'nobody writes their own storage');
select throws_ok($$select public.invite_member((select id from ids where name = 'ws1'), 'bas@twee.test')$$, '42501', null, 'no inviting yourself elsewhere');
select is((select count(*)::int from public.search_workspace((select id from ids where name = 'ws1'), 'booton')), 0, 'no searching elsewhere');

-- Invites
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a', 'anna.berg@een.test');
insert into ids select 'invite', public.invite_member((select id from ids where name = 'ws1'), ' Cas@Een.test ');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b', 'bas@twee.test');
select throws_ok($$select public.accept_invite((select id from ids where name = 'invite'))$$, 'P0001', null, 'an invite only works for its address');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000c', 'cas@een.test');
select is((select workspace_name from public.my_invites()), 'Bureau 1', 'the invitee sees who invites');
select lives_ok($$select public.accept_invite((select id from ids where name = 'invite'))$$, 'the invitee joins');
select is((select count(*)::int from public.clients), 1, 'and sees the clients');
select throws_ok($$select public.invite_member((select id from ids where name = 'ws1'), 'dirk@een.test')$$, '42501', null, 'an editor can''t invite');
with x as (delete from public.members where user_id = '00000000-0000-0000-0000-00000000000a' returning 1) select is((select count(*)::int from x), 0, 'an editor can''t remove the owner');

select pg_temp.act_as('00000000-0000-0000-0000-00000000000a', 'anna.berg@een.test');
select throws_ok($$delete from public.members where user_id = '00000000-0000-0000-0000-00000000000a'$$, 'P0001', null, 'the last owner can''t leave');

-- One free workspace per person
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b', 'bas@twee.test');
select throws_ok($$select public.create_workspace('Nog een')$$, 'P0001', null, 'no second trial next to the first');
select throws_ok($$update public.profiles set trial_started_at = null$$, '42501', null, 'nobody restarts their own trial');
select set_config('role', 'postgres', true);
delete from public.workspaces where id = (select id from ids where name = 'ws2');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b', 'bas@twee.test');
select lives_ok($$insert into ids select 'ws3', public.create_workspace('Opnieuw')$$, 'a new workspace after deleting the old one');
select ok((public.workspace_usage((select id from ids where name = 'ws3')) ->> 'active')::boolean, 'free does not end');
select is(public.workspace_usage((select id from ids where name = 'ws3')) -> 'secondsUsed', public.workspace_usage((select id from ids where name = 'ws3')) -> 'secondsLimit', 'but starting over gives no new minutes');

select set_config('role', 'postgres', true);
delete from public.workspaces where id = (select id from ids where name = 'ws3');
delete from auth.users where id = '00000000-0000-0000-0000-00000000000b';
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000d', 'bas+2@twee.test');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000d', 'bas+2@twee.test');
insert into ids select 'ws4', public.create_workspace('Nieuw account');
select is(public.workspace_usage((select id from ids where name = 'ws4')) -> 'secondsUsed', public.workspace_usage((select id from ids where name = 'ws4')) -> 'secondsLimit', 'nor does a new account on the same address');

-- A planted password
select set_config('role', 'postgres', true);
insert into auth.users (id, email, encrypted_password) values ('00000000-0000-0000-0000-00000000000e', 'eva@een.test', 'hash');
select is((select encrypted_password from auth.users where email = 'eva@een.test'), '', 'an account never gets a password');
update auth.users set encrypted_password = 'hash' where email = 'eva@een.test';
select is((select encrypted_password from auth.users where email = 'eva@een.test'), '', 'not later either');

-- Metered use, as the server. Free has 60 minutes and 20 GB.
select set_config('role', 'service_role', true);
select isnt(public.charge_usage((select id from ids where name = 'ws1'), '00000000-0000-0000-0000-00000000000a', 'transcription', 3000), null, 'use within the plan');
select is(public.charge_usage((select id from ids where name = 'ws1'), null, 'transcription', 601), null, 'not a second more than the plan');
select is(public.charge_usage((select id from ids where name = 'ws1'), null, 'transcription', 'NaN'), null, 'not a number never fits');
select ok(public.reserve_file((select id from ids where name = 'ws1'), 'a', 15000000000), 'a file that fits');
select ok(not public.reserve_file((select id from ids where name = 'ws1'), 'b', 6000000000), 'a file that does not');
select ok(public.reserve_file((select id from ids where name = 'ws1'), 'a', 1), 'the same file again');
select is((select size from public.stored_files where key = 'a'), 15000000000, 'does not make it smaller');
select public.forget_files((select id from ids where name = 'ws1'), '{a}', '{}');
select ok(public.reserve_file((select id from ids where name = 'ws1'), 'b', 6000000000), 'a deleted file gives its room back');

-- The nightly check: this video exists, the other does not
select results_eq(
  $$select * from public.reconcile_files(jsonb_build_array(
    jsonb_build_object('key', (select id from ids where name = 'ws1') || '/v/30000000-0000-0000-0000-000000000001/film.mov', 'size', 500, 'old', true),
    jsonb_build_object('key', (select id from ids where name = 'ws1') || '/v/30000000-0000-0000-0000-000000000009/wees.mov', 'size', 500, 'old', true),
    jsonb_build_object('key', (select id from ids where name = 'ws1') || '/v/30000000-0000-0000-0000-000000000009/net-binnen.mov', 'size', 500, 'old', false),
    jsonb_build_object('key', 'iets-anders.txt', 'size', 500, 'old', true)), '', null)$$,
  $$select (select id from ids where name = 'ws1') || '/v/30000000-0000-0000-0000-000000000009/wees.mov'$$, 'only an old file without its video may go');
select is((select size from public.stored_files where key like '%/film.mov'), 500::bigint, 'a file nobody booked counts from now on');
select is((select count(*)::int from public.stored_files where key = 'b'), 1, 'a fresh booking stays');

-- Unlimited, for our own workspace
select set_config('role', 'postgres', true);
update public.workspaces set plan_id = 'unlimited' where id = (select id from ids where name = 'ws1');
select set_config('role', 'service_role', true);
select isnt(public.charge_usage((select id from ids where name = 'ws1'), null, 'transcription', 90000), null, 'unlimited has room for 25 hours');
select ok(public.reserve_file((select id from ids where name = 'ws1'), 'groot', 50000000000000), 'and for 50 TB');

-- Seats: an invite from before the plan got smaller
select set_config('role', 'postgres', true);
with i as (insert into public.invites (workspace_id, email) select id, 'eva@een.test' from ids where name = 'ws1' returning id) insert into ids select 'late', id from i;
update public.workspaces set plan_id = 'solo' where id = (select id from ids where name = 'ws1');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000e', 'eva@een.test');
select throws_ok($$select public.accept_invite((select id from ids where name = 'late'))$$, 'P0001', 'Alle plekken in deze werkruimte zijn bezet. Vraag de eigenaar om plek te maken.', 'no more members than seats');

-- One workspace can't fill the database
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a', 'anna.berg@een.test');
select throws_ok($$update public.versions set edit = jsonb_build_object('x', repeat('x', 3000000))$$, '23514', null, 'no giant rows');
insert into public.version_snapshots (workspace_id, version_id, data, created_at) select id, '40000000-0000-0000-0000-000000000001', '{}', now() - n * interval '1 minute' from ids, generate_series(1, 60) n where name = 'ws1';
select is((select count(*)::int from public.version_snapshots), 50, 'the last 50 snapshots are kept');

-- Signed out
select set_config('role', 'anon', true), set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.clients) + (select count(*)::int from public.workspaces) + (select count(*)::int from public.videos), 0, 'signed out sees nothing');

select * from finish();
rollback;
