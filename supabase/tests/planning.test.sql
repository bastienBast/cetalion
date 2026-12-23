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
  (pg_temp.uid(3), 'T-autre', 'Autre formateur', false, true, false),
  (pg_temp.uid(4), 'T-E1', 'Étudiant 1', false, false, true),
  (pg_temp.uid(5), 'T-E2', 'Étudiant 2', false, false, true);
insert into classes values (pg_temp.uid(11), 'Test A', 'test'), (pg_temp.uid(12), 'Test B', 'test');
insert into enrolments values (pg_temp.uid(4), pg_temp.uid(11)), (pg_temp.uid(5), pg_temp.uid(12));
insert into subjects values (pg_temp.uid(21), 'Test matière 1'), (pg_temp.uid(22), 'Test matière 2');
insert into lessons (id, subject_id, trainer_id, held_on, starts_at, ends_at, room) values
  (pg_temp.uid(51), pg_temp.uid(21), pg_temp.uid(2), '2090-01-02', '08:00', '10:00', 'B12'),
  (pg_temp.uid(52), pg_temp.uid(22), pg_temp.uid(3), '2090-01-02', '10:00', '12:00', 'B12');
insert into lesson_classes values (pg_temp.uid(51), pg_temp.uid(11)), (pg_temp.uid(52), pg_temp.uid(12));

set local role anon;
select throws_ok('select * from lessons', '42501', null, 'sans connexion, aucune séance');
select throws_ok('select * from schedule_trainers()', '42501', null, 'sans connexion, aucun nom de formateur');

set local role authenticated;
select pg_temp.sign_in(6);
select is_empty('select * from lessons', 'un compte sans profil ne voit aucune séance');
select is_empty('select * from schedule_trainers()', 'un compte sans profil ne voit aucun formateur');

select pg_temp.sign_in(4);
select results_eq('select id from lessons', array[pg_temp.uid(51)], 'un étudiant voit les séances de sa classe seulement');
select results_eq('select class_id from lesson_classes', array[pg_temp.uid(11)], 'et leurs classes seulement');
select results_eq('select full_name from schedule_trainers()', array['Formateur'], 'et le nom de ses formateurs seulement');
select throws_ok(
  $$select create_lessons(array[date '2090-01-03'], '08:00', '09:00', pg_temp.uid(21), null, array[pg_temp.uid(11)], '')$$,
  '42501', null, 'un étudiant n''ajoute pas de séance');
select throws_ok(
  $$select update_lesson(pg_temp.uid(51), false, '2090-01-03', '08:00', '09:00', pg_temp.uid(21), null, array[pg_temp.uid(11)], '')$$,
  '42501', null, 'un étudiant ne modifie pas de séance');
select throws_ok(
  $$insert into lessons (subject_id, held_on, starts_at, ends_at) values (pg_temp.uid(21), '2090-01-03', '08:00', '09:00')$$,
  '42501', null, 'même directement dans la table');
select throws_ok(
  $$insert into lesson_classes values (pg_temp.uid(52), pg_temp.uid(11))$$, '42501', null, 'un étudiant ne s''ajoute pas à une séance');
select is_empty('update lessons set cancelled = true returning 1', 'un étudiant n''annule pas de séance');
select is_empty('delete from lessons returning 1', 'un étudiant ne supprime pas de séance');

select pg_temp.sign_in(2);
select is(
  (select count(*)::int from lessons where held_on = '2090-01-02'), 2, 'un formateur voit tout le planning');
select isnt_empty(
  $$update lessons set room = 'C3' where id = pg_temp.uid(52) returning 1$$, 'un formateur modifie la séance d''un autre');
select is(
  create_lessons(array['2090-02-06', '2090-02-13', '2090-02-20', '2090-02-13']::date[], '08:00', '10:00',
    pg_temp.uid(21), pg_temp.uid(2), array[pg_temp.uid(11), pg_temp.uid(12)], ' A1 '),
  3, 'une répétition crée une séance par date');
select is(
  (select count(distinct series_id)::int from lessons where held_on between '2090-02-01' and '2090-02-28'),
  1, 'les séances répétées sont liées');
select throws_ok(
  $$select create_lessons(array[date '2090-01-03'], '08:00', '09:00', pg_temp.uid(21), null, '{}', '')$$,
  'P0001', null, 'une séance sans classe est refusée');
select throws_ok(
  $$select create_lessons(array[date '2090-01-03'], '10:00', '10:00', pg_temp.uid(21), null, array[pg_temp.uid(11)], '')$$,
  '23514', null, 'une séance sans durée est refusée');
select throws_ok(
  $$select create_lessons(array[date '2090-01-03'], '08:00', '10:00', pg_temp.uid(21), pg_temp.uid(4), array[pg_temp.uid(11)], '')$$,
  '23514', null, 'un étudiant ne peut pas être le formateur');

select results_eq(
  $$select held_on, same_trainer, same_room, same_classes from lesson_conflicts(
    array['2090-02-06', '2090-02-07']::date[], '09:00', '11:00', pg_temp.uid(3), array[pg_temp.uid(11)], 'a1')$$,
  $$values (date '2090-02-06', false, true, array['Test A'])$$,
  'les conflits de salle et de classe sont signalés');
select is_empty(
  $$select * from lesson_conflicts(array[date '2090-02-06'], '10:00', '11:00', pg_temp.uid(2), array[pg_temp.uid(11)], 'A1')$$,
  'deux séances qui se suivent ne sont pas en conflit');

select is(
  update_lesson((select id from lessons where held_on = '2090-02-13'), true, '2090-02-14', '13:00', '15:00',
    pg_temp.uid(22), pg_temp.uid(3), array[pg_temp.uid(12)], 'D4'),
  2, 'la séance et les suivantes sont modifiées');
select results_eq(
  $$select held_on, room from lessons where held_on between '2090-02-01' and '2090-02-28' order by held_on$$,
  $$values (date '2090-02-06', 'A1'), (date '2090-02-14', 'D4'), (date '2090-02-21', 'D4')$$,
  'les suivantes se décalent, la précédente ne bouge pas');
select results_eq(
  $$select count(*)::int from lesson_classes lc join lessons l on l.id = lc.lesson_id where l.room = 'D4'$$,
  array[2], 'les classes sont remplacées');
do $$ begin perform create_lessons(array[date '2090-02-22'], '13:00', '14:00', pg_temp.uid(21), pg_temp.uid(3), array[pg_temp.uid(11)], ''); end $$;
select results_eq(
  $$select held_on, same_trainer from lesson_conflicts(array[date '2090-02-15'], '13:00', '15:00', pg_temp.uid(3),
    array[pg_temp.uid(12)], '', (select id from lessons where held_on = '2090-02-14'), true)$$,
  $$values (date '2090-02-22', true)$$,
  'les conflits des séances suivantes sont signalés, sans compter celles que l''on déplace');
update lessons set cancelled = true where held_on = '2090-02-22';
select is_empty(
  $$select * from lesson_conflicts(array[date '2090-02-22'], '13:00', '15:00', pg_temp.uid(3), array[pg_temp.uid(11)], '')$$,
  'une séance annulée ne bloque personne');

select pg_temp.sign_in(1);
select isnt_empty(
  $$delete from lessons where id = pg_temp.uid(51) returning 1$$, 'un administrateur supprime une séance');
select throws_ok(
  $$delete from classes where id = pg_temp.uid(12)$$, '23503', null, 'une classe avec des séances ne se supprime pas');

select * from finish();
rollback;
