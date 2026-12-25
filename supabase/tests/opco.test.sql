begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

create function pg_temp.uid(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.sign_in(n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(n), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.uid(n)::text, true);
end;
$$;
-- Fait comme si les relances dataient de n jours de plus.
create function pg_temp.age_reminders(n integer) returns void language sql as $$
  update public.opco_reminders set created_at = created_at - make_interval(days => n);
$$;

delete from opco_files;
delete from opco_reminders;
insert into auth.users (id, email)
select pg_temp.uid(n), 'test' || n || '@comptes.cetalion.invalid' from generate_series(1, 4) n;
insert into profiles (id, login, full_name, is_admin, is_trainer, is_student, closed_at) values
  (pg_temp.uid(1), 'T-admin', 'Admin', true, false, false, null),
  (pg_temp.uid(2), 'T-formateur', 'Formateur', false, true, false, null),
  (pg_temp.uid(3), 'T-ferme', 'Admin fermé', true, false, false, now()),
  (pg_temp.uid(4), 'T-E1', 'Étudiant 1', false, false, true, null);
update opco_settings set reply_to = 'compta@ecole.fr', automatic = false, payment_days = 30, repeat_days = 15, max_reminders = 2;
insert into opcos (id, name, email) values
  (pg_temp.uid(10), 'T-Opco A', 'a@opco.fr'), (pg_temp.uid(11), 'T-Opco B', '');

select pg_temp.sign_in(1);
set local role authenticated;
select lives_ok($$
  select create_opco_file(
    jsonb_build_object('student_id', pg_temp.uid(4), 'student_name', 'Étudiant 1', 'company', '', 'reference', 'D-1', 'note', '',
      'opco_id', pg_temp.uid(10), 'starts_on', '2026-09-01', 'ends_on', '2028-08-31', 'annual_amount', 7500, 'reminders_paused', false),
    '[{"label": "Avance", "amount": 3000, "due_on": "2026-09-01"}, {"label": "Solde", "amount": 750, "due_on": "2028-08-31"}]')
$$, 'L''administrateur crée un dossier avec ses échéances');
select is((select count(*) from opco_payments), 2::bigint, 'Les échéances sont créées');
select throws_ok($$
  select create_opco_file(
    jsonb_build_object('student_id', null, 'student_name', 'Autre', 'company', '', 'reference', '', 'note', '',
      'opco_id', pg_temp.uid(10), 'starts_on', '2026-09-01', 'ends_on', '2028-08-31', 'annual_amount', 7500, 'reminders_paused', false),
    '[{"label": "Avance", "amount": 0, "due_on": "2026-09-01"}]')
$$, '23514', null, 'Une échéance invalide est refusée');
select is((select count(*) from opco_files), 1::bigint, 'et le dossier n''est pas créé à moitié');
select throws_ok($$ update opco_payments set paid_on = '2026-10-01' $$, '23514', null, 'Pas de paiement sans facture');
select throws_ok($$ insert into opco_reminders (opco_id, payment_ids, email, automatic) values (pg_temp.uid(10), '{}', 'x@y.fr', false) $$,
  '42501', null, 'Le suivi des relances ne s''écrit pas à la main');
select throws_ok($$ select * from claim_opco_reminders() $$, '42501', null, 'Seul le serveur réserve les relances');

select pg_temp.sign_in(2);
select is((select count(*) from opco_files) + (select count(*) from opco_payments) + (select count(*) from opcos)
  + (select count(*) from opco_settings), 0::bigint, 'Un formateur ne voit rien');
select throws_ok($$ insert into opcos (name) values ('Pirate') $$, '42501', null, 'Un formateur n''ajoute rien');
select pg_temp.sign_in(4);
select is((select count(*) from opco_files) + (select count(*) from opco_payments), 0::bigint, 'Un étudiant ne voit pas son dossier');
select pg_temp.sign_in(3);
select is((select count(*) from opco_files), 0::bigint, 'Un administrateur fermé ne voit rien');
reset role;

update opco_payments set invoiced_on = (now() at time zone 'Europe/Paris')::date - 30, invoice_number = 'F-1' where label = 'Avance';
select is((select count(*) from claim_opco_reminders(pg_temp.uid(10))), 0::bigint, 'Pas en retard le dernier jour du délai');
update opco_payments set invoiced_on = invoiced_on - 1 where label = 'Avance';
select is((select count(*) from claim_opco_reminders()), 0::bigint, 'Rien d''automatique tant que c''est désactivé');
update opco_files set reminders_paused = true;
select is((select count(*) from claim_opco_reminders(pg_temp.uid(10))), 0::bigint, 'Un dossier suspendu n''est pas relancé');
update opco_files set reminders_paused = false;
select results_eq(
  $$ select opco, email, reply_to, jsonb_array_length(invoices), invoices -> 0 ->> 'number' from claim_opco_reminders(pg_temp.uid(10)) $$,
  $$ values ('T-Opco A', 'a@opco.fr', 'compta@ecole.fr', 1, 'F-1') $$, 'Une relance manuelle contient la facture en retard');
select is((select count(*) from claim_opco_reminders(pg_temp.uid(10))), 0::bigint, 'Pas deux relances le même jour');
update opco_reminders set status = 'failed';
select is((select count(*) from claim_opco_reminders(pg_temp.uid(10))), 1::bigint, 'Un échec peut être réessayé');
update opco_reminders set status = 'sent' where status = 'sending';

update opco_settings set automatic = true;
select pg_temp.age_reminders(14);
select is((select count(*) from claim_opco_reminders()), 0::bigint, 'L''automatique attend le délai entre deux relances');
select pg_temp.age_reminders(1);
select is((select count(*) from claim_opco_reminders()), 1::bigint, 'puis relance');
select pg_temp.age_reminders(60);
select is((select count(*) from claim_opco_reminders()), 0::bigint, 'et s''arrête au nombre maximal');
update opco_settings set max_reminders = 10;
update opco_payments set paid_on = current_date where label = 'Avance';
select is((select count(*) from claim_opco_reminders()), 0::bigint, 'Une facture payée n''est plus relancée');
update opco_payments set paid_on = null;
update opco_files set opco_id = pg_temp.uid(11);
select is((select count(*) from claim_opco_reminders()), 0::bigint, 'Un OPCO sans adresse n''est pas relancé');

select throws_ok($$ delete from opcos where id = pg_temp.uid(11) $$, '23503', null, 'Un OPCO utilisé ne se supprime pas');
delete from auth.users where id = pg_temp.uid(4);
select results_eq($$ select student_id, student_name from opco_files $$, $$ values (null::uuid, 'Étudiant 1') $$,
  'Le dossier survit à la suppression du compte');

select * from finish();
rollback;
