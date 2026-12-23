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
-- Fait comme si les annonces en attente dataient de six minutes.
create function pg_temp.wait() returns void language sql as $$
  update public.mail_notices
  set created_at = created_at - interval '6 minutes', next_try_at = next_try_at - interval '6 minutes' where status = 'pending';
$$;

delete from mail_notices;
insert into auth.users (id, email)
select pg_temp.uid(n), 'test' || n || '@comptes.cetalion.invalid' from generate_series(1, 5) n;
insert into profiles (id, login, full_name, is_admin, is_trainer, is_student) values
  (pg_temp.uid(1), 'T-admin', 'Admin', true, false, false),
  (pg_temp.uid(2), 'T-formateur', 'Formateur', false, true, false),
  (pg_temp.uid(4), 'T-E1', 'Étudiant 1', false, false, true),
  (pg_temp.uid(5), 'T-E2', 'Étudiant 2', false, false, true);
insert into classes values (pg_temp.uid(11), 'Test A', 'test');
insert into enrolments values (pg_temp.uid(4), pg_temp.uid(11)), (pg_temp.uid(5), pg_temp.uid(11));
insert into subjects values (pg_temp.uid(21), 'Test matière 1');
insert into courses values (pg_temp.uid(31), pg_temp.uid(11), pg_temp.uid(21), pg_temp.uid(2), 2);
insert into assessments (id, course_id, semester, title) values
  (pg_temp.uid(41), pg_temp.uid(31), 1, 'Ancienne'), (pg_temp.uid(42), pg_temp.uid(31), 1, 'Nouvelle');
insert into grades (assessment_id, student_id, score) values
  (pg_temp.uid(41), pg_temp.uid(4), 12), (pg_temp.uid(42), pg_temp.uid(4), 13), (pg_temp.uid(42), pg_temp.uid(5), 9);

set local role authenticated;
select pg_temp.sign_in(1);
select lives_ok(
  $$insert into student_emails values (pg_temp.uid(4), 'e1@example.com')$$, 'l''administrateur enregistre une adresse');
select throws_ok(
  $$insert into student_emails values (pg_temp.uid(5), 'pas une adresse')$$, '23514', null, 'une adresse invalide est refusée');
update mail_settings set enabled = false;
update assessments set published_at = now() where id = pg_temp.uid(41);
select is_empty('select 1 from mail_notices', 'rien n''est annoncé tant que les mails sont désactivés');
select throws_ok(
  $$update mail_settings set enabled = true, sender_email = ''$$, '23514', null, 'pas d''activation sans expéditeur');
update mail_settings set enabled = true, sender_name = 'CFA', sender_email = 'cfa@example.com';
select throws_ok('select * from claim_student_mails(10)', '42501', null, 'seul le serveur réserve les mails');

select pg_temp.sign_in(2);
select is_empty('select * from student_emails', 'un formateur ne lit pas les adresses');
select is_empty('select * from mail_settings', 'un formateur ne lit pas les réglages');
select lives_ok(
  $$update assessments set published_at = now() where id = pg_temp.uid(42)$$, 'un formateur publie une évaluation');
select is_empty('select * from mail_notices', 'un formateur ne lit pas le suivi des mails');
select pg_temp.sign_in(4);
select is_empty('select * from student_emails', 'un étudiant ne lit pas les adresses');
reset role;

select results_eq(
  'select student_id, assessment_id from mail_notices', $$values (pg_temp.uid(4), pg_temp.uid(42))$$,
  'la publication annonce la note aux seuls étudiants qui ont une adresse');
select is_empty('select * from claim_student_mails(10)', 'on attend la fin de la saisie');

insert into report_cards (student_id, class_id, semester, content, published_at)
values (pg_temp.uid(4), pg_temp.uid(11), 1, '{}', now());
select pg_temp.wait();
-- Une note de plus, saisie dans une évaluation déjà publiée, prolonge l'attente.
insert into grades (assessment_id, student_id, score) values (pg_temp.uid(41), pg_temp.uid(5), 10);
insert into student_emails values (pg_temp.uid(5), 'e2@example.com');
update grades set score = null where assessment_id = pg_temp.uid(41) and student_id = pg_temp.uid(4);
update grades set score = 15 where assessment_id = pg_temp.uid(41) and student_id = pg_temp.uid(4);
select is_empty('select * from claim_student_mails(10)', 'une nouvelle note prolonge l''attente');
select pg_temp.wait();
select results_eq(
  'select full_name, email, cardinality(notice_ids), subjects, semesters from claim_student_mails(10)',
  $$values ('Étudiant 1', 'e1@example.com', 3, array['Test matière 1'], array[1::smallint])$$,
  'notes et bulletin sont réunis dans un seul mail');
select is_empty('select * from claim_student_mails(10)', 'un mail réservé n''est pas envoyé deux fois');

update mail_notices set status = 'sent';
update grades set score = 16 where assessment_id = pg_temp.uid(42) and student_id = pg_temp.uid(4);
update assessments set published_at = null where id = pg_temp.uid(42);
update assessments set published_at = now() where id = pg_temp.uid(42);
select is_empty(
  $$select 1 from mail_notices where status = 'pending' and student_id = pg_temp.uid(4)$$,
  'une note corrigée ou republiée n''est pas annoncée de nouveau');
select isnt_empty(
  $$select 1 from mail_notices where status = 'pending' and student_id = pg_temp.uid(5)$$,
  'une adresse ajoutée entre-temps est prévenue à la republication');
update assessments set published_at = null where id = pg_temp.uid(42);
select pg_temp.wait();
select is_empty('select * from claim_student_mails(10)', 'une évaluation dépubliée n''est plus annoncée');

update report_cards set comment = 'Corrigé', published_at = now() + interval '1 minute' where student_id = pg_temp.uid(4);
select is_empty($$select 1 from mail_notices where status = 'pending'$$, 'republier sans rouvrir n''annonce rien');
update report_cards set content = null, published_at = null where student_id = pg_temp.uid(4);
update report_cards set content = '{}', published_at = now() where student_id = pg_temp.uid(4);
select isnt_empty($$select 1 from mail_notices where status = 'pending'$$, 'un bulletin rouvert puis republié est annoncé');

select vault.create_secret('http://projet.invalid', 'project_url')
where not exists (select 1 from vault.secrets where name = 'project_url');
select private.send_due_mails();
select is_empty('select 1 from net.http_request_queue', 'pas d''appel tant que rien n''est prêt');
select pg_temp.wait();
select private.send_due_mails();
select isnt_empty(
  $$select 1 from net.http_request_queue where url like '%/functions/v1/send-mails'$$, 'un mail prêt déclenche l''envoi');

update mail_notices set created_at = now() - interval '15 days' where status = 'pending';
select is_empty('select * from claim_student_mails(10)', 'une annonce trop ancienne n''est plus envoyée');
select isnt_empty($$select 1 from mail_notices where status = 'expired'$$, 'elle est marquée comme abandonnée');

insert into mail_notices (student_id, class_id, semester) values (pg_temp.uid(4), pg_temp.uid(11), 1);
select pg_temp.wait();
select close_account(pg_temp.uid(4));
select is_empty('select * from student_emails where student_id = pg_temp.uid(4)', 'fermer un compte efface son adresse');
select is_empty('select * from claim_student_mails(10)', 'un compte fermé ne reçoit plus de mail');
update profiles set closed_at = now() where id = pg_temp.uid(1);
set local role authenticated;
select pg_temp.sign_in(1);
select is_empty('select * from student_emails', 'un administrateur au compte fermé ne lit plus les adresses');
reset role;

select * from finish();
rollback;
