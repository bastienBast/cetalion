begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(27);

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
insert into profiles (id, login, full_name, is_admin, is_trainer, is_student, closed_at) values
  (pg_temp.uid(1), 'T-admin', 'Admin', true, false, false, null),
  (pg_temp.uid(2), 'T-formateur', 'Formateur', false, true, false, null),
  (pg_temp.uid(3), 'T-ferme', 'Admin fermé', true, false, false, now()),
  (pg_temp.uid(4), 'T-E1', 'Étudiant 1', false, false, true, null),
  (pg_temp.uid(5), 'T-E2', 'Étudiant 2', false, false, true, null);
insert into classes values (pg_temp.uid(11), 'Test A', 'test'), (pg_temp.uid(12), 'Test B', 'test');
insert into enrolments values (pg_temp.uid(4), pg_temp.uid(11)), (pg_temp.uid(5), pg_temp.uid(12));
insert into subjects values (pg_temp.uid(21), 'Test matière 1'), (pg_temp.uid(22), 'Test matière 2');
insert into courses values
  (pg_temp.uid(31), pg_temp.uid(11), pg_temp.uid(21), pg_temp.uid(2), 2),
  (pg_temp.uid(32), pg_temp.uid(12), pg_temp.uid(21), pg_temp.uid(2), 1);
insert into assessments (id, course_id, semester, title) values
  (pg_temp.uid(41), pg_temp.uid(31), 1, 'A'), (pg_temp.uid(42), pg_temp.uid(32), 1, 'B');
insert into grades (assessment_id, student_id, score) values
  (pg_temp.uid(41), pg_temp.uid(4), 12), (pg_temp.uid(42), pg_temp.uid(5), 9);
insert into appreciations values (pg_temp.uid(31), pg_temp.uid(4), 1, 'Bien'), (pg_temp.uid(32), pg_temp.uid(5), 1, 'Bien');
insert into report_cards (student_id, class_id, semester, content, published_at) values
  (pg_temp.uid(4), pg_temp.uid(11), 1, '{}', now()), (pg_temp.uid(5), pg_temp.uid(12), 1, '{}', now());
insert into lessons (id, subject_id, trainer_id, held_on, starts_at, ends_at) values
  (pg_temp.uid(51), pg_temp.uid(21), pg_temp.uid(2), '2027-01-04', '09:00', '10:00'),
  (pg_temp.uid(52), pg_temp.uid(21), pg_temp.uid(2), '2027-01-05', '09:00', '10:00'),
  (pg_temp.uid(53), pg_temp.uid(22), pg_temp.uid(2), '2027-01-06', '09:00', '10:00');
insert into lesson_classes values
  (pg_temp.uid(51), pg_temp.uid(11)), (pg_temp.uid(52), pg_temp.uid(11)), (pg_temp.uid(52), pg_temp.uid(12)),
  (pg_temp.uid(53), pg_temp.uid(12));

set local role anon;
select throws_ok('select delete_class(pg_temp.uid(11))', '42501', null, 'sans connexion, aucune suppression');

set local role authenticated;
select pg_temp.sign_in(2);
select throws_ok('select delete_class(pg_temp.uid(11))', '42501', null, 'un formateur ne supprime pas de classe');
select throws_ok('select delete_course(pg_temp.uid(31))', '42501', null, 'ni de matière dans une classe');
select throws_ok('select delete_subject(pg_temp.uid(22))', '42501', null, 'ni de matière commune');
select pg_temp.sign_in(4);
select throws_ok('select delete_class(pg_temp.uid(11))', '42501', null, 'un étudiant non plus');
select pg_temp.sign_in(3);
select throws_ok('select delete_class(pg_temp.uid(11))', '42501', null, 'un administrateur fermé non plus');

select pg_temp.sign_in(1);
select throws_ok('select erase_account_data(pg_temp.uid(4))', '42501', null, 'l''effacement d''un compte passe par le serveur');
select is(class_usage(pg_temp.uid(11)),
  '{"students": 1, "courses": 1, "assessments": 1, "grades": 1, "reports": 1, "lessons": 1, "attendance": 0}'::jsonb,
  'le décompte d''une classe laisse de côté les séances communes');
select is(course_usage(pg_temp.uid(31)), '{"assessments": 1, "grades": 1, "appreciations": 1}'::jsonb,
  'le décompte d''une matière');

select lives_ok('select delete_class(pg_temp.uid(11))', 'l''administrateur supprime une classe remplie');
select is_empty('select 1 from classes where id = pg_temp.uid(11)', 'la classe a disparu');
select is_empty('select 1 from grades where student_id = pg_temp.uid(4)', 'ses notes aussi');
select is_empty('select 1 from report_cards where student_id = pg_temp.uid(4)', 'ses bulletins aussi');
select isnt_empty('select 1 from profiles where id = pg_temp.uid(4)', 'le compte de l''étudiant reste');
select results_eq(
  'select id from lessons where id in (pg_temp.uid(51), pg_temp.uid(52)) order by id', array[pg_temp.uid(52)],
  'une séance commune reste');
select results_eq(
  'select count(*)::int from grades where student_id = pg_temp.uid(5)', array[1], 'l''autre classe garde ses notes');

select throws_ok('select delete_subject(pg_temp.uid(21))', 'P0001', null, 'une matière utilisée par une classe est gardée');
select lives_ok('select delete_subject(pg_temp.uid(22))', 'une matière sans classe est supprimée');
select is_empty('select 1 from lessons where id = pg_temp.uid(53)', 'avec ses séances');

reset role;
set local role service_role;
select lives_ok('select erase_account_data(pg_temp.uid(5))', 'le serveur efface les données d''un étudiant');
reset role;
select is_empty('select 1 from grade_history where student_id = pg_temp.uid(5)', 'y compris l''historique de ses notes');
select lives_ok('delete from auth.users where id = pg_temp.uid(5)', 'puis son compte');
select is_empty('select 1 from appreciations where student_id = pg_temp.uid(5)', 'ses appréciations partent avec lui');

set local role authenticated;
select pg_temp.sign_in(1);
select lives_ok('select delete_course(pg_temp.uid(32))', 'l''administrateur retire une matière évaluée');
select is_empty('select 1 from assessments where id = pg_temp.uid(42)', 'avec ses évaluations');

reset role;
select lives_ok('delete from auth.users where id = pg_temp.uid(2)', 'un formateur s''efface');
select results_eq(
  'select trainer_id from lessons where id = pg_temp.uid(52)', array[null::uuid], 'ses séances restent, sans formateur');

select * from finish();
rollback;
