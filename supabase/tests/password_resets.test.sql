begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

create function pg_temp.uid(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

delete from password_resets;
insert into auth.users (id, email)
select pg_temp.uid(n), 'test' || n || '@comptes.cetalion.invalid' from generate_series(1, 4) n;
insert into profiles (id, login, full_name, is_admin, is_trainer, is_student) values
  (pg_temp.uid(1), 'T-admin', 'Admin', true, false, false),
  (pg_temp.uid(2), 'T-formateur', 'Formateur', false, true, false),
  (pg_temp.uid(3), 'T-E1', 'Étudiant 1', false, false, true),
  (pg_temp.uid(4), 'T-E2', 'Étudiant 2', false, false, true);
insert into student_emails values
  (pg_temp.uid(1), 'admin@example.com'), (pg_temp.uid(2), 'formateur@example.com'), (pg_temp.uid(3), 'e1@example.com');

set local role anon;
select throws_ok($$select * from claim_password_reset('T-E1')$$, '42501', null, 'un visiteur n''appelle pas la fonction');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(1), 'role', 'authenticated')::text, true);
select throws_ok($$select * from claim_password_reset('T-E1')$$, '42501', null, 'même un administrateur ne l''appelle pas');
select throws_ok('select * from password_resets', '42501', null, 'personne ne lit les demandes');

set local role service_role;
select results_eq(
  $$select * from claim_password_reset(' t-e1 ')$$, $$values ('T-E1', 'Étudiant 1', 'e1@example.com')$$,
  'le destinataire est trouvé sans tenir compte des majuscules');
select isnt_empty($$select * from claim_password_reset('T-formateur')$$, 'un formateur peut demander un lien');
select isnt_empty($$select * from claim_password_reset('T-admin')$$, 'un administrateur aussi');
select is_empty($$select * from claim_password_reset('inconnu')$$, 'rien pour un identifiant inconnu');
select is_empty($$select * from claim_password_reset('T-E2')$$, 'rien pour un compte sans adresse');

select claim_password_reset('T-E1');
select claim_password_reset('T-E1');
select is_empty($$select * from claim_password_reset('T-E1')$$, 'pas plus de trois liens par heure');
update password_resets set created_at = now() - interval '61 minutes';
select isnt_empty($$select * from claim_password_reset('T-E1')$$, 'un nouveau lien est possible une heure plus tard');

insert into password_resets (user_id) select pg_temp.uid(4) from generate_series(1, 50);
select is_empty($$select * from claim_password_reset('T-formateur')$$, 'pas plus de cinquante liens par jour');
delete from password_resets;
reset role;
update profiles set closed_at = now() where id = pg_temp.uid(3);
set local role service_role;
select is_empty($$select * from claim_password_reset('T-E1')$$, 'rien pour un compte fermé');
reset role;

select * from finish();
rollback;
