-- For our own workspace. Numbers nobody reaches, so every check stays the same. Set by hand: nobody can pick this plan.
insert into public.plans (id, name, position, price_cents, seats, minutes, storage_gb) values ('unlimited', 'Onbeperkt', 4, 0, 1000, 1000000, 1000000);
