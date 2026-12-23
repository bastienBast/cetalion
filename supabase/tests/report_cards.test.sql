begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(19);

-- Données propres à ce test, annulées à la fin.
create function pg_temp.uid(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.sign_in(n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(n), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.uid(n)::text, true);
end;
$$;

insert into auth.users (id, email)
select pg_temp.uid(n), 'test' || n || '@comptes.cetalion.invalid' from generate_series(1, 5) n;
insert into profiles (id, login, full_name, is_admin, is_trainer, is_student) values
  (pg_temp.uid(1), 'T-admin', 'Admin', true, false, false),
  (pg_temp.uid(2), 'T-formateur', 'Formateur', false, true, false),
  (pg_temp.uid(3), 'T-autre', 'Autre formateur', false, true, false),
  (pg_temp.uid(4), 'T-E1', 'Étudiant 1', false, false, true),
  (pg_temp.uid(5), 'T-E2', 'Étudiant 2', false, false, true);
insert into classes values (pg_temp.uid(11), 'Test A', 'test'), (pg_temp.uid(12), 'Test B', 'test');
insert into enrolments values (pg_temp.uid(4), pg_temp.uid(11)), (pg_temp.uid(5), pg_temp.uid(12));
insert into subjects values (pg_temp.uid(21), 'Test matière 1'), (pg_temp.uid(22), 'Test matière 2');
insert into courses values
  (pg_temp.uid(31), pg_temp.uid(11), pg_temp.uid(21), pg_temp.uid(2), 2),
  (pg_temp.uid(32), pg_temp.uid(12), pg_temp.uid(22), pg_temp.uid(3), 1);
insert into appreciations values (pg_temp.uid(32), pg_temp.uid(5), 1, 'Autre cours');
insert into report_cards (student_id, class_id, semester, comment, content, published_at) values
  (pg_temp.uid(4), pg_temp.uid(11), 1, 'Publié', '{"average": 12}', now()),
  (pg_temp.uid(4), pg_temp.uid(11), 2, 'Brouillon', null, null),
  (pg_temp.uid(5), pg_temp.uid(12), 1, 'Autre', '{"average": 9}', now());

set local role anon;
select throws_ok('select * from appreciations', '42501', null, 'sans connexion, aucune appréciation');
select throws_ok('select * from report_cards', '42501', null, 'sans connexion, aucun bulletin');

set local role authenticated;
select pg_temp.sign_in(2);
select lives_ok(
  $$insert into appreciations values (pg_temp.uid(31), pg_temp.uid(4), 1, 'Bon travail')
    on conflict (course_id, student_id, semester) do update set comment = excluded.comment$$,
  'un formateur écrit une appréciation dans son cours');
select results_eq('select comment from appreciations', array['Bon travail'], 'un formateur ne lit que celles de ses cours');
select throws_ok(
  $$insert into appreciations values (pg_temp.uid(32), pg_temp.uid(5), 2, 'X')$$,
  '42501', null, 'un formateur n''écrit pas dans un autre cours');
select throws_ok(
  $$insert into appreciations values (pg_temp.uid(31), pg_temp.uid(5), 1, 'X')$$,
  '42501', null, 'pas d''appréciation pour un étudiant d''une autre classe');
select throws_ok(
  $$update appreciations set comment = repeat('a', 181)$$, '23514', null, 'une appréciation est limitée à 180 caractères');
select is_empty('select * from school', 'un formateur ne lit pas les coordonnées à imprimer');
select is_empty('select * from report_cards', 'un formateur ne lit pas les bulletins');
select throws_ok(
  $$insert into report_cards (student_id, class_id, semester) values (pg_temp.uid(4), pg_temp.uid(11), 3)$$,
  '42501', null, 'un formateur ne prépare pas de bulletin');

select pg_temp.sign_in(4);
select results_eq('select comment from report_cards', array['Publié'], 'un étudiant ne lit que son bulletin publié');
select is_empty('select * from appreciations', 'un étudiant ne lit pas les appréciations avant le bulletin');
select throws_ok(
  $$insert into appreciations values (pg_temp.uid(31), pg_temp.uid(4), 2, 'X')$$,
  '42501', null, 'un étudiant n''écrit pas d''appréciation');
select is_empty(
  $$update report_cards set comment = 'X' returning 1$$, 'un étudiant ne modifie pas son bulletin');

select pg_temp.sign_in(1);
select results_eq('select count(*)::int from report_cards', array[3], 'un administrateur lit tous les bulletins');
select throws_ok(
  $$update report_cards set published_at = now() where semester = 2$$,
  '23514', null, 'un bulletin publié a toujours un contenu');
select lives_ok(
  $$update report_cards set content = null, published_at = null where student_id = pg_temp.uid(4) and semester = 1$$,
  'un administrateur rouvre un bulletin');

select isnt_empty(
  $$update school set name = 'CFA Test' returning 1$$, 'un administrateur modifie les coordonnées de l''établissement');

select pg_temp.sign_in(4);
select is_empty('select * from report_cards', 'un bulletin rouvert disparaît chez l''étudiant');

select * from finish();
rollback;
