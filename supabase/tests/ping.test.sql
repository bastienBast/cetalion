begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(2);

set local role anon;
select ok(public.ping(), 'Le site réveille la base sans connexion');
reset role;

select is(
  (select array_agg(p.proname::text) from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and has_function_privilege('anon', p.oid, 'execute')),
  array['ping'],
  'Aucune autre fonction n''est ouverte sans connexion'
);

select * from finish();
rollback;
