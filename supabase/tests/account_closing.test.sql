begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(29);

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
select pg_temp.uid(n), 'test' || n || '@comptes.cetalion.invalid' from generate_series(1, 6) n;
insert into profiles (id, login, full_name, is_admin, is_trainer, is_student) values
  (pg_temp.uid(1), 'T-admin', 'Admin', true, false, false),
  (pg_temp.uid(2), 'T-formateur', 'Formateur', false, true, false),
  (pg_temp.uid(3), 'T-vide', 'Compte vide', false, true, false),
  (pg_temp.uid(4), 'T-E1', 'Étudiant 1', false, false, true),
  (pg_temp.uid(5), 'T-E2', 'Étudiant 2', false, false, true),
  (pg_temp.uid(6), 'T-admin2', 'Autre admin', true, false, false);
insert into classes values (pg_temp.uid(11), 'Test A', 'test'), (pg_temp.uid(12), 'Test B', 'test');
insert into enrolments values (pg_temp.uid(4), pg_temp.uid(11)), (pg_temp.uid(5), pg_temp.uid(11));
insert into subjects values (pg_temp.uid(21), 'Test matière 1');
insert into courses values (pg_temp.uid(31), pg_temp.uid(11), pg_temp.uid(21), pg_temp.uid(2), 2);
insert into assessments (id, course_id, semester, title, published_at) values
  (pg_temp.uid(41), pg_temp.uid(31), 1, 'Publiée', now()), (pg_temp.uid(42), pg_temp.uid(31), 1, 'Seconde', now());
insert into grades (assessment_id, student_id, score) values (pg_temp.uid(41), pg_temp.uid(4), 12);
insert into report_cards (student_id, class_id, semester, content, published_at) values
  (pg_temp.uid(4), pg_temp.uid(11), 1, '{"average": 12}', now());
insert into lessons (id, subject_id, trainer_id, held_on, starts_at, ends_at) values
  (pg_temp.uid(51), pg_temp.uid(21), pg_temp.uid(2), '2027-01-04', '09:00', '10:00');
insert into lesson_classes values (pg_temp.uid(51), pg_temp.uid(11));

set local role authenticated;
select pg_temp.sign_in(1);
select is(account_usage(pg_temp.uid(4)),
  '{"grades": 1, "reports": 1, "appreciations": 0, "courses": 0, "lessons": 0, "entries": 0, "attendance": 0}'::jsonb,
  'l''administrateur voit ce qui est rattaché à un étudiant');
select is(account_usage(pg_temp.uid(2)),
  '{"grades": 0, "reports": 0, "appreciations": 0, "courses": 1, "lessons": 1, "entries": 0, "attendance": 0}'::jsonb,
  'et à un formateur');
select throws_ok('select close_account(pg_temp.uid(4))', '42501', null, 'la fermeture passe par le serveur');
select throws_ok('update profiles set closed_at = now()', '42501', null, 'closed_at ne se modifie pas directement');

reset role;
set local role service_role;
select is((account_usage(pg_temp.uid(4)) ->> 'grades')::int, 1, 'le serveur obtient le même décompte');
select lives_ok('select close_account(pg_temp.uid(4))', 'le serveur ferme un compte étudiant');
select lives_ok('select close_account(pg_temp.uid(2))', 'le serveur ferme un compte formateur');
select lives_ok('select close_account(pg_temp.uid(6))', 'le serveur ferme un compte administrateur');

reset role;
select throws_ok('delete from auth.users where id = pg_temp.uid(4)', '23503', null,
  'un compte avec des notes ne peut pas être effacé');
select lives_ok('delete from auth.users where id = pg_temp.uid(3)', 'un compte vide peut l''être');

set local role authenticated;
select pg_temp.sign_in(4);
select is_empty('select * from profiles', 'un étudiant fermé ne lit plus son profil');
select is_empty('select * from grades', 'ni ses notes');
select is_empty('select * from report_cards', 'ni ses bulletins');
select is_empty('select * from lessons', 'ni le planning');
select is_empty('select * from schedule_trainers()', 'ni les noms des formateurs');

select pg_temp.sign_in(2);
select is_empty('select * from grades', 'un formateur fermé ne lit plus les notes');
select is_empty('update grades set score = 1 returning 1', 'et n''en corrige plus');
select is_empty('select * from schedule_trainers()', 'ni les noms de l''équipe');
select throws_ok(
  $$insert into assessments (course_id, semester, title) values (pg_temp.uid(31), 1, 'X')$$,
  '42501', null, 'ni ne crée d''évaluation');

select pg_temp.sign_in(6);
select is_empty('select * from profiles', 'un administrateur fermé ne lit plus les comptes');
select is_empty('select * from grades', 'ni les notes');

select pg_temp.sign_in(1);
select results_eq('select score from grades where student_id = pg_temp.uid(4)', array[12.00::numeric], 'les notes d''un compte fermé sont conservées');
select isnt_empty('select 1 from report_cards where student_id = pg_temp.uid(4)', 'ses bulletins aussi');
select is_empty('select 1 from enrolments where student_id = pg_temp.uid(4)', 'il n''est plus dans la classe');
select results_eq('select active from schedule_trainers() where id = pg_temp.uid(2)', array[false], 'le formateur fermé reste nommé, inactif');
select throws_ok(
  $$insert into lessons (subject_id, trainer_id, held_on, starts_at, ends_at)
    values (pg_temp.uid(21), pg_temp.uid(2), '2027-01-05', '09:00', '10:00')$$,
  '23514', null, 'pas de nouvelle séance pour un formateur fermé');

-- Un étudiant noté dans la classe A et passé en classe B, une ancienne classe et un étudiant parti.
select is(import_grades('{
  "session": "test",
  "students": [
    {"login": "T-E1", "className": "Test B"},
    {"login": "T-E2", "className": "Test B", "session": "test 2"}
  ],
  "courses": [{"className": "Test A", "session": "test 1", "subject": "Test matière 1", "coefficient": 2}],
  "assessments": [{
    "importKey": "k", "className": "Test A", "session": "test 1", "subject": "Test matière 1", "semester": 1,
    "title": "Reprise", "coefficient": 1, "maxScore": 20, "heldOn": "2026-03-12",
    "grades": [{"login": "T-E2", "score": 13, "absent": false, "comment": ""}]
  }]
}'), '{"grades": 1, "assessments": 1}'::jsonb, 'l''import reprend les notes d''une classe quittée');
select is_empty('select 1 from enrolments where student_id = pg_temp.uid(4)', 'l''import n''inscrit pas un compte fermé');
select results_eq(
  $$select session from classes where name in ('Test A', 'Test B') order by session$$,
  array['test', 'test', 'test 1', 'test 2'], 'chaque ligne garde sa session');

select * from finish();
rollback;
