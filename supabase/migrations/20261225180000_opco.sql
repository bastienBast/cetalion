-- Suivi des paiements des OPCO, réservé à l'administrateur : dossiers, échéances et relances par mail.

create table public.opcos (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  -- Sans adresse, aucune relance ne part.
  email text not null default ''
    check (email = '' or (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254))
);
create unique index opcos_name_key on public.opcos (lower(name));
insert into public.opcos (name) values
  ('AFDAS'), ('AKTO'), ('ATLAS'), ('Constructys'), ('L''Opcommerce'), ('OCAPIAT'), ('OPCO 2i'),
  ('OPCO EP'), ('OPCO Mobilités'), ('OPCO Santé'), ('Uniformation');

create table public.opco_files (
  id uuid primary key default gen_random_uuid(),
  -- Le nom est recopié : le suivi des paiements survit à la suppression du compte de l'étudiant.
  student_id uuid references public.profiles (id) on delete set null,
  student_name text not null check (btrim(student_name) <> ''),
  company text not null default '',
  opco_id uuid not null references public.opcos (id) on delete restrict,
  reference text not null default '',
  starts_on date not null,
  ends_on date not null,
  annual_amount numeric(10, 2) not null check (annual_amount > 0),
  note text not null default '',
  reminders_paused boolean not null default false,
  created_at timestamptz not null default now(),
  check (ends_on > starts_on)
);
create index opco_files_student_id_idx on public.opco_files (student_id);
create index opco_files_opco_id_idx on public.opco_files (opco_id);

create table public.opco_payments (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.opco_files (id) on delete cascade,
  label text not null check (btrim(label) <> ''),
  amount numeric(10, 2) not null check (amount > 0),
  -- Date à partir de laquelle l'échéance peut être facturée.
  due_on date not null,
  invoiced_on date,
  invoice_number text not null default '',
  paid_on date,
  constraint opco_payments_paid_after_invoice check (paid_on is null or paid_on >= invoiced_on and invoiced_on is not null)
);
create index opco_payments_file_id_idx on public.opco_payments (file_id);

create table public.opco_settings (
  only_row boolean primary key default true check (only_row),
  payment_days integer not null default 30 check (payment_days between 0 and 180),
  automatic boolean not null default false,
  repeat_days integer not null default 15 check (repeat_days between 1 and 90),
  max_reminders integer not null default 3 check (max_reminders between 1 and 10),
  -- Les réponses des OPCO arrivent à cette adresse, pas à celle de l'expéditeur automatique.
  reply_to text not null default '' check (reply_to = '' or reply_to ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint opco_settings_complete check (not automatic or reply_to <> '')
);
insert into public.opco_settings default values;

-- « sending » qui dure : l'envoi a été interrompu, on ne sait pas si le mail est parti. Il compte comme envoyé.
create table public.opco_reminders (
  id bigint generated always as identity primary key,
  opco_id uuid not null references public.opcos (id) on delete cascade,
  payment_ids uuid[] not null,
  email text not null,
  automatic boolean not null,
  status text not null default 'sending' check (status in ('sending', 'sent', 'skipped', 'failed')),
  error text,
  created_at timestamptz not null default now()
);
create index opco_reminders_opco_id_idx on public.opco_reminders (opco_id);

do $$
declare
  target text;
begin
  foreach target in array array['opcos', 'opco_files', 'opco_payments', 'opco_settings', 'opco_reminders'] loop
    execute format('alter table public.%I enable row level security', target);
    execute format('revoke all on public.%I from anon, authenticated', target);
    execute format('grant all on public.%I to service_role', target);
    execute format(
      'create policy "Réservé à l''administrateur" on public.%I for all to authenticated
        using ((select private.is_admin())) with check ((select private.is_admin()))', target);
    execute format(
      'create policy "Compte ouvert" on public.%I as restrictive for all to authenticated
        using ((select private.has_profile())) with check ((select private.has_profile()))', target);
  end loop;
end;
$$;
grant select, insert, update, delete on public.opcos, public.opco_files, public.opco_payments to authenticated;
grant select, update on public.opco_settings to authenticated;
grant select on public.opco_reminders to authenticated;

-- Crée le dossier et ses échéances d'un seul coup. Les règles d'accès s'appliquent.
create function public.create_opco_file(file jsonb, payments jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  created uuid;
begin
  insert into public.opco_files
    (student_id, student_name, company, opco_id, reference, starts_on, ends_on, annual_amount, note, reminders_paused)
  select r.student_id, r.student_name, r.company, r.opco_id, r.reference, r.starts_on, r.ends_on, r.annual_amount,
    r.note, r.reminders_paused
  from jsonb_populate_record(null::public.opco_files, file) r
  returning id into created;
  insert into public.opco_payments (file_id, label, amount, due_on)
  select created, r.label, r.amount, r.due_on
  from jsonb_populate_recordset(null::public.opco_payments, payments) r;
  return created;
end;
$$;

-- Factures en retard à relancer. Une relance manuelle (for_opco) est possible une fois par jour. Une relance
-- automatique suit les réglages : délai entre deux relances et nombre maximal par facture.
create function private.opco_payments_to_remind(for_opco uuid) returns table (payment_id uuid, opco_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id, f.opco_id
  from public.opco_payments p
  join public.opco_files f on f.id = p.file_id
  join public.opcos o on o.id = f.opco_id
  cross join public.opco_settings s
  cross join (select (now() at time zone 'Europe/Paris')::date as today) d
  where p.invoiced_on + s.payment_days < d.today and p.paid_on is null
    and not f.reminders_paused and o.email <> '' and s.reply_to <> ''
    and case
      when for_opco is not null then
        f.opco_id = for_opco
        and not exists (
          select 1 from public.opco_reminders r
          where p.id = any (r.payment_ids) and r.status in ('sending', 'sent')
            and (r.created_at at time zone 'Europe/Paris')::date = d.today
        )
      else
        s.automatic
        and not exists (
          select 1 from public.opco_reminders r
          where p.id = any (r.payment_ids) and r.status <> 'failed'
            and (r.created_at at time zone 'Europe/Paris')::date > d.today - s.repeat_days
        )
        and (
          select count(*) from public.opco_reminders r where p.id = any (r.payment_ids) and r.status <> 'failed'
        ) < s.max_reminders
    end;
$$;

-- Réserve les relances à envoyer, une par OPCO, pour qu'aucune facture ne parte deux fois.
create function public.claim_opco_reminders(for_opco uuid default null) returns table (
  id bigint, opco text, email text, reply_to text, school text, invoices jsonb
)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(hashtext('claim_opco_reminders'));
  return query
  with claimed as (
    insert into public.opco_reminders (opco_id, payment_ids, email, automatic)
    select o.id, array_agg(d.payment_id), o.email, for_opco is null
    from private.opco_payments_to_remind(for_opco) d join public.opcos o on o.id = d.opco_id
    group by o.id, o.email
    returning id, opco_id, payment_ids, email
  )
  select c.id, o.name, c.email, s.reply_to, (select name from public.school), (
    select jsonb_agg(jsonb_build_object(
      'number', p.invoice_number, 'label', p.label, 'amount', p.amount, 'invoicedOn', p.invoiced_on,
      'student', f.student_name, 'company', f.company, 'reference', f.reference
    ) order by p.invoiced_on, f.student_name, p.id)
    from public.opco_payments p join public.opco_files f on f.id = p.file_id
    where p.id = any (c.payment_ids)
  )
  from claimed c join public.opcos o on o.id = c.opco_id cross join public.opco_settings s;
end;
$$;

create function private.send_opco_reminders() returns void
language plpgsql security definer set search_path = '' as $$
declare
  project_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
begin
  if project_url is not null and exists (select 1 from private.opco_payments_to_remind(null)) then
    perform net.http_post(
      url := project_url || '/functions/v1/opco-reminders', body := '{"action": "automatic"}'::jsonb,
      timeout_milliseconds := 60000
    );
  end if;
end;
$$;

revoke all on function public.create_opco_file(jsonb, jsonb), private.opco_payments_to_remind(uuid),
  public.claim_opco_reminders(uuid), private.send_opco_reminders()
from public, anon, authenticated;
grant execute on function public.create_opco_file(jsonb, jsonb) to authenticated;
grant execute on function public.claim_opco_reminders(uuid) to service_role;

-- Du lundi au vendredi, à 8 h UTC. Rien ne part tant que « automatic » est faux.
select cron.schedule('relancer-les-opco', '0 8 * * 1-5', 'select private.send_opco_reminders()');
