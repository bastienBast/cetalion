begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(41);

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
create function pg_temp.drawing() returns text language sql immutable as $$ select 'M10 10 L50 60 L90 20 L140 70' $$;
create function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Europe/Paris')::date $$;

insert into auth.users (id, email)
select pg_temp.uid(n), 'test' || n || '@comptes.cetalion.invalid' from generate_series(1, 7) n;
insert into profiles (id, login, full_name, is_admin, is_trainer, is_student) values
  (pg_temp.uid(1), 'T-admin', 'Admin', true, false, false),
  (pg_temp.uid(2), 'T-formateur', 'Formateur', false, true, false),
  (pg_temp.uid(3), 'T-autre', 'Autre formateur', false, true, false),
  (pg_temp.uid(4), 'T-E1', 'Étudiant 1', false, false, true),
  (pg_temp.uid(5), 'T-E2', 'Étudiant 2', false, false, true),
  (pg_temp.uid(6), 'T-E3', 'Étudiant 3', false, false, true);
insert into classes values (pg_temp.uid(11), 'Test A', 'test'), (pg_temp.uid(12), 'Test B', 'test');
insert into enrolments values
  (pg_temp.uid(4), pg_temp.uid(11)), (pg_temp.uid(5), pg_temp.uid(11)), (pg_temp.uid(6), pg_temp.uid(12));
insert into subjects values (pg_temp.uid(21), 'Test matière 1');
insert into lessons (id, subject_id, trainer_id, held_on, starts_at, ends_at) values
  (pg_temp.uid(51), pg_temp.uid(21), pg_temp.uid(2), pg_temp.today(), '00:00', '23:59'),
  (pg_temp.uid(52), pg_temp.uid(21), pg_temp.uid(2), pg_temp.today() + 1, '08:00', '10:00'),
  (pg_temp.uid(53), pg_temp.uid(21), pg_temp.uid(2), pg_temp.today() - 1, '08:00', '10:00'),
  (pg_temp.uid(54), pg_temp.uid(21), null, pg_temp.today(), '00:00', '23:59');
insert into lesson_classes select pg_temp.uid(n), pg_temp.uid(11) from generate_series(51, 54) n;

set local role anon;
select throws_ok('select * from attendance', '42501', null, 'sans connexion, aucune présence');
select throws_ok('select * from my_attendance()', '42501', null, 'même par la fonction');

set local role authenticated;
select pg_temp.sign_in(3);
select throws_ok('select open_attendance(pg_temp.uid(51))', '42501', null, 'un autre formateur n''ouvre pas la feuille');
select throws_ok('select * from attendance_roster(pg_temp.uid(51))', '42501', null, 'et ne voit pas les étudiants');

select pg_temp.sign_in(2);
select throws_ok('select open_attendance(pg_temp.uid(52))', 'P0001', null, 'la feuille ne s''ouvre pas la veille');
select throws_ok('select open_attendance(pg_temp.uid(53))', 'P0001', null, 'ni le lendemain');
select lives_ok('select open_attendance(pg_temp.uid(51))', 'le formateur ouvre la feuille de sa séance');
select matches((select code from attendance_sheets), '^[0-9]{6}$', 'il voit un code à six chiffres');
select is((select count(*)::int from attendance_roster(pg_temp.uid(51))), 2, 'et les étudiants attendus');
select set_config('test.code', (select code from attendance_sheets), true);
select throws_ok(
  $$insert into attendance (lesson_id, student_id, student_name, class_name, absent)
    values (pg_temp.uid(51), pg_temp.uid(4), 'x', 'x', true)$$, '42501', null, 'personne n''écrit directement dans la table');

select pg_temp.sign_in(4);
select is_empty('select * from attendance_sheets', 'un étudiant ne lit pas le code');
select results_eq('select lesson_id, to_sign from my_attendance()', $$values (pg_temp.uid(51), true)$$, 'il voit la séance à signer');
select throws_ok(
  $$select sign_attendance(pg_temp.uid(51), 'faux', pg_temp.drawing())$$, 'P0001', null, 'un mauvais code est refusé');
select throws_ok(
  $$select sign_attendance(pg_temp.uid(51), current_setting('test.code'), '')$$, 'P0001', null, 'une signature vide est refusée');
select throws_ok(
  $$select sign_attendance(pg_temp.uid(51), current_setting('test.code'), 'M10 10 <script>alert(1)</script>')$$,
  'P0001', null, 'un autre contenu qu''un tracé est refusé');
select throws_ok(
  $$select sign_attendance_here(pg_temp.uid(51), pg_temp.uid(5), pg_temp.drawing())$$, '42501', null,
  'un étudiant ne signe pas pour un autre');
select lives_ok(
  $$select sign_attendance(pg_temp.uid(51), current_setting('test.code'), pg_temp.drawing())$$, 'le bon code permet de signer');
select throws_ok(
  $$select sign_attendance(pg_temp.uid(51), current_setting('test.code'), pg_temp.drawing())$$, 'P0001', null, 'une seule fois');
select is((select to_sign from my_attendance()), false, 'la séance n''est plus à signer');

select pg_temp.sign_in(6);
select throws_ok(
  $$select sign_attendance(pg_temp.uid(51), current_setting('test.code'), pg_temp.drawing())$$, '42501', null,
  'un étudiant d''une autre classe ne signe pas');
select is_empty('select * from attendance', 'et ne voit pas les présences des autres');

select pg_temp.sign_in(2);
select throws_ok(
  $$select close_attendance(pg_temp.uid(51), pg_temp.drawing())$$, 'P0001', null, 'pas de clôture avec un étudiant sans réponse');
select throws_ok(
  $$select mark_absent(pg_temp.uid(51), array[pg_temp.uid(6)])$$, 'P0001', null, 'un étudiant d''une autre classe n''est pas noté');
select lives_ok($$select mark_absent(pg_temp.uid(51), array[pg_temp.uid(5)])$$, 'le formateur note un absent');
select lives_ok($$select clear_attendance(pg_temp.uid(51), pg_temp.uid(5))$$, 'se corrige');
select lives_ok(
  $$select sign_attendance_here(pg_temp.uid(51), pg_temp.uid(5), pg_temp.drawing())$$, 'et fait signer sur son appareil');
select throws_ok(
  $$update lessons set starts_at = '01:00' where id = pg_temp.uid(51)$$, 'P0001', null, 'une séance émargée ne se déplace plus');
select throws_ok(
  $$delete from lessons where id = pg_temp.uid(51)$$, 'P0001', null, 'et ne se supprime plus depuis le planning');
select throws_ok(
  $$insert into lesson_classes values (pg_temp.uid(51), pg_temp.uid(12))$$, 'P0001', null, 'ses classes ne changent plus');
select lives_ok($$update lessons set room = 'C3' where id = pg_temp.uid(51)$$, 'sa salle peut être corrigée');

select pg_temp.sign_in(1);
select throws_ok(
  $$select close_attendance(pg_temp.uid(51), pg_temp.drawing())$$, '42501', null,
  'l''administrateur ne signe pas à la place du formateur');
select throws_ok('select open_attendance(pg_temp.uid(54))', 'P0001', null, 'une séance sans formateur ne s''émarge pas');

select pg_temp.sign_in(2);
select lives_ok($$select close_attendance(pg_temp.uid(51), pg_temp.drawing())$$, 'le formateur signe la feuille');
select throws_ok(
  $$select mark_absent(pg_temp.uid(51), array[pg_temp.uid(5)])$$, 'P0001', null, 'plus rien ne change ensuite');
select throws_ok('select reopen_attendance(pg_temp.uid(51))', '42501', null, 'un formateur ne rouvre pas la feuille');

select pg_temp.sign_in(1);
select results_eq(
  'select action from attendance_log order by id',
  array['opened', 'signed', 'absent', 'cleared', 'signed', 'closed'], 'chaque geste est gardé');
select is((account_usage(pg_temp.uid(4)) ->> 'attendance')::int, 1, 'les présences comptent avant de supprimer un compte');
select is((class_usage(pg_temp.uid(11)) ->> 'attendance')::int, 1, 'et avant de supprimer une classe');
select lives_ok('select reopen_attendance(pg_temp.uid(51))', 'l''administrateur rouvre la feuille');
select lives_ok('select delete_class(pg_temp.uid(11))', 'il supprime une classe avec ses feuilles de présence');
select is_empty('select * from attendance_sheets', 'les feuilles partent avec elle');

select * from finish();
rollback;
