begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(43);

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
insert into subjects values (pg_temp.uid(21), 'Test matière 1'), (pg_temp.uid(22), 'Test matière 2');
insert into courses values
  (pg_temp.uid(31), pg_temp.uid(11), pg_temp.uid(21), pg_temp.uid(2), 2),
  (pg_temp.uid(32), pg_temp.uid(12), pg_temp.uid(22), pg_temp.uid(3), 1);
insert into assessments (id, course_id, semester, title, max_score, published_at) values
  (pg_temp.uid(41), pg_temp.uid(31), 1, 'Publiée', 20, now()),
  (pg_temp.uid(42), pg_temp.uid(31), 1, 'Non publiée', 10, null),
  (pg_temp.uid(43), pg_temp.uid(32), 1, 'Autre cours', 20, now());
insert into grades (assessment_id, student_id, score) values
  (pg_temp.uid(41), pg_temp.uid(4), 12), (pg_temp.uid(41), pg_temp.uid(5), 15),
  (pg_temp.uid(42), pg_temp.uid(4), 8), (pg_temp.uid(43), pg_temp.uid(6), 10);

set local role anon;
select throws_ok('select * from profiles', '42501', null, 'sans connexion, aucun profil');
select throws_ok('select * from classes', '42501', null, 'sans connexion, aucune classe');
select throws_ok('select * from grades', '42501', null, 'sans connexion, aucune note');
select throws_ok('select * from grade_history', '42501', null, 'sans connexion, aucun historique');
select throws_ok('select import_grades(''{}'')', '42501', null, 'sans connexion, aucun import');

set local role authenticated;
select pg_temp.sign_in(7);
select is_empty('select * from classes', 'un compte sans profil ne voit aucune classe');
select is_empty('select * from profiles', 'un compte sans profil ne voit aucun profil');

select pg_temp.sign_in(4);
select results_eq('select score from grades', array[12.00::numeric], 'un étudiant lit seulement sa note publiée');
select results_eq('select title from assessments', array['Publiée'], 'un étudiant ne voit pas une évaluation non publiée');
select results_eq('select login from profiles', array['T-E1'], 'un étudiant ne voit que son profil');
select is_empty('select * from grade_history', 'un étudiant ne lit pas l''historique');
select throws_ok(
  $$insert into grades (assessment_id, student_id, score) values (pg_temp.uid(41), pg_temp.uid(4), 20)$$,
  '42501', null, 'un étudiant ne crée pas de note');
select is_empty('update grades set score = 20 returning 1', 'un étudiant ne modifie pas de note');
select throws_ok('delete from grades', '42501', null, 'un étudiant ne supprime pas de note');
select is_empty('update profiles set is_admin = true returning 1', 'un étudiant ne devient pas administrateur');
select throws_ok(
  $$insert into classes (name, session) values ('X', 'x')$$, '42501', null, 'un étudiant ne crée pas de classe');

select pg_temp.sign_in(2);
select results_eq(
  'select count(*)::int from grades', array[3], 'un formateur lit les notes de son cours seulement');
select set_eq(
  'select login from profiles', array['T-formateur', 'T-E1', 'T-E2'], 'un formateur voit ses étudiants seulement');
select isnt_empty(
  $$update grades set score = 14 where assessment_id = pg_temp.uid(41) and student_id = pg_temp.uid(4) returning 1$$,
  'un formateur corrige une note de son cours');
select is_empty(
  $$update grades set score = 1 where assessment_id = pg_temp.uid(43) returning 1$$,
  'un formateur ne corrige pas une note d''un autre cours');
select throws_ok(
  $$insert into assessments (course_id, semester, title) values (pg_temp.uid(32), 1, 'X')$$,
  '42501', null, 'un formateur ne crée pas d''évaluation dans un autre cours');
select is_empty('update profiles set is_admin = true returning 1', 'un formateur ne devient pas administrateur');
select is_empty(
  $$update courses set trainer_id = pg_temp.uid(2) returning 1$$, 'un formateur ne s''attribue pas un cours');
select results_eq(
  $$select old_score, new_score, changed_by from grade_history where old_score is not null$$,
  $$values (12.00::numeric, 14.00::numeric, pg_temp.uid(2))$$,
  'l''historique garde l''ancienne note, la nouvelle et l''auteur');
select throws_ok(
  $$update grades set score = 20.01 where assessment_id = pg_temp.uid(41) and student_id = pg_temp.uid(4)$$,
  '23514', null, '20,01 est refusé');
select throws_ok(
  $$update grades set score = -1 where assessment_id = pg_temp.uid(41) and student_id = pg_temp.uid(4)$$,
  '23514', null, '-1 est refusé');
select throws_ok(
  $$update grades set score = 12 where assessment_id = pg_temp.uid(42) and student_id = pg_temp.uid(4)$$,
  '23514', null, '12 est refusé sur un barème de 10');
select throws_ok(
  $$update assessments set max_score = 10 where id = pg_temp.uid(41)$$,
  '23514', null, 'un barème ne descend pas sous une note existante');
select throws_ok(
  $$insert into grades (assessment_id, student_id, score) values (pg_temp.uid(41), pg_temp.uid(6), 10)$$,
  '23514', null, 'pas de note pour un étudiant d''une autre classe');
select throws_ok(
  $$update grades set exempt = true where assessment_id = pg_temp.uid(41) and student_id = pg_temp.uid(5)$$,
  '23514', null, 'une dispense ne garde pas de note');
select throws_ok(
  $$update grades set score = null, absent = true, exempt = true where assessment_id = pg_temp.uid(41) and student_id = pg_temp.uid(5)$$,
  '23514', null, 'une dispense n''est pas une absence');
select isnt_empty(
  $$update grades set score = null, exempt = true where assessment_id = pg_temp.uid(41) and student_id = pg_temp.uid(5) returning 1$$,
  'un formateur dispense un étudiant de son cours');
select results_eq(
  $$select old_score, old_exempt, new_score, new_exempt from grade_history where new_exempt$$,
  $$values (15.00::numeric, false, null::numeric, true)$$, 'l''historique garde la note remplacée par une dispense');
select throws_ok(
  $$insert into grade_history (assessment_id, student_id) values (pg_temp.uid(41), pg_temp.uid(4))$$,
  '42501', null, 'personne n''écrit dans l''historique');
select throws_ok(
  $$select import_grades('{}')$$, '42501', null, 'un formateur ne peut pas importer');

select pg_temp.sign_in(1);
select isnt_empty(
  $$update grades set score = 11 where assessment_id = pg_temp.uid(43) returning 1$$,
  'un administrateur corrige toutes les notes');
select throws_ok(
  $$delete from courses where id = pg_temp.uid(31)$$, '23503', null, 'une matière évaluée ne se supprime pas');
select lives_ok(
  $$update enrolments set class_id = pg_temp.uid(12) where student_id = pg_temp.uid(4)$$,
  'un administrateur change un étudiant de classe');

create temporary table payload as select jsonb_build_object(
  'session', 'test',
  'classes', '["Test C"]'::jsonb,
  'students', '[]'::jsonb,
  'courses', '[{"className": "Test A", "subject": "Test matière 3", "coefficient": 4}]'::jsonb,
  'assessments', '[{
    "importKey": "k", "className": "Test A", "subject": "Test matière 3", "semester": 1, "title": "Reprise",
    "coefficient": 1, "maxScore": 20, "heldOn": "2026-03-12",
    "grades": [
      {"login": "t-e2", "score": 13.5, "absent": false, "comment": "Bien"},
      {"login": "t-e1", "score": null, "absent": false, "exempt": true, "comment": ""}
    ]
  }]'::jsonb
) as content;
select is(
  import_grades((select content from payload)), '{"grades": 2, "assessments": 1}'::jsonb, 'l''import ajoute les notes');
select results_eq(
  $$select p.login, g.exempt from grades g join profiles p on p.id = g.student_id
    join assessments a on a.id = g.assessment_id where a.title = 'Reprise' order by p.login$$,
  $$values ('T-E1', true), ('T-E2', false)$$, 'l''import reprend une dispense, et accepte une note sans cette information');
select is(
  import_grades((select content from payload)), '{"grades": 0, "assessments": 0}'::jsonb,
  'le même import n''ajoute rien la seconde fois');
select throws_ok(
  $$select import_grades(jsonb_set(jsonb_set((select content from payload), '{classes}', '["Test D"]'),
    '{assessments,0,grades,0,login}', '"inconnu"'))$$,
  'P0001', null, 'un import avec un étudiant inconnu échoue');
-- « Test D » a été ajoutée avant l'erreur, puis annulée avec le reste.

select pg_temp.sign_in(4);
select results_eq(
  'select score from grades', array[14.00::numeric], 'après un changement de classe, l''étudiant garde ses notes');

select * from finish();
rollback;
