-- Dossiers OPCO fictifs, datés par rapport au jour du lancement : une facture en retard, une en attente, une à facturer.
do $$
declare
  students uuid[];
  created uuid;
  start_date date := date_trunc('month', current_date - interval '8 months')::date;
begin
  select array_agg(id order by login) into students from (select id, login from public.profiles where login in ('E101', 'E102', 'E103')) s;
  for i in 1..3 loop
    insert into public.opco_files (student_id, student_name, company, opco_id, reference, starts_on, ends_on, annual_amount)
    select students[i], p.full_name, 'Entreprise Fictive ' || i, o.id, 'TEST-' || (1000 + i), start_date,
      (start_date + interval '2 years' - interval '1 day')::date, 7500
    from public.profiles p, public.opcos o
    where p.id = students[i] and o.name = (array['AKTO', 'ATLAS', 'AKTO'])[i]
    returning id into created;
    insert into public.opco_payments (file_id, label, amount, due_on, invoiced_on, invoice_number, paid_on) values
      (created, 'Année 1, avance (40 %)', 3000, start_date, start_date + 5, 'F-10' || i, start_date + 30),
      (created, 'Année 1, 7e mois (30 %)', 2250, (start_date + interval '6 months')::date,
        case i when 1 then current_date - 45 when 2 then current_date - 10 end, case when i < 3 then 'F-20' || i else '' end, null),
      (created, 'Année 1, 10e mois (20 %)', 1500, (start_date + interval '9 months')::date, null, '', null),
      (created, 'Année 1, solde (10 %) + Année 2, avance (40 %)', 3750, (start_date + interval '12 months')::date, null, '', null);
  end loop;
  update public.opcos set email = lower(name) || '@example.com' where name in ('AKTO', 'ATLAS');
  update public.opco_settings set reply_to = 'compta@example.com';
end;
$$;
