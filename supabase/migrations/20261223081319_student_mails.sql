-- Mails aux étudiants : une nouvelle note ou un nouveau bulletin est disponible.
-- Les déclencheurs remplissent une file ; toutes les minutes, la fonction « send-mails » envoie ce qui est prêt.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- À part des profils : un formateur lit le profil de ses étudiants, mais pas leur adresse.
create table public.student_emails (
  student_id uuid primary key references public.profiles (id) on delete cascade,
  email text not null check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254)
);

create table public.mail_settings (
  only_row boolean primary key default true check (only_row),
  enabled boolean not null default false,
  sender_name text not null default '' check (char_length(sender_name) <= 70),
  sender_email text not null default ''
    check (sender_email = '' or sender_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  app_url text not null default '' check (app_url = '' or app_url ~ '^https?://[^[:space:]]+$'),
  constraint mail_settings_complete check (not enabled or (sender_email <> '' and btrim(sender_name) <> ''))
);
insert into public.mail_settings default values;

create table public.mail_notices (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles (id) on delete cascade,
  -- Une note (assessment_id) ou un bulletin (class_id et semester).
  assessment_id uuid references public.assessments (id) on delete cascade,
  class_id uuid references public.classes (id) on delete cascade,
  semester smallint,
  status text not null default 'pending' check (status in ('pending', 'sent', 'skipped', 'expired')),
  created_at timestamptz not null default now(),
  next_try_at timestamptz not null default now(),
  sent_at timestamptz,
  error text,
  check (
    (assessment_id is not null and class_id is null and semester is null)
    or (assessment_id is null and class_id is not null and semester is not null)
  )
);
-- Une note n'est annoncée qu'une fois. Un bulletin rouvert puis republié est annoncé de nouveau.
create unique index mail_notices_grade_key on public.mail_notices (student_id, assessment_id)
  where assessment_id is not null;
create unique index mail_notices_report_key on public.mail_notices (student_id, class_id, semester)
  where class_id is not null and status = 'pending';
create index mail_notices_pending_idx on public.mail_notices (student_id) where status = 'pending';
create index mail_notices_assessment_id_idx on public.mail_notices (assessment_id);
create index mail_notices_class_id_idx on public.mail_notices (class_id);

alter table public.student_emails enable row level security;
alter table public.mail_settings enable row level security;
alter table public.mail_notices enable row level security;
revoke all on public.student_emails, public.mail_settings, public.mail_notices from anon, authenticated;
grant select, insert, update, delete on public.student_emails to authenticated;
grant select, update on public.mail_settings to authenticated;
grant select on public.mail_notices to authenticated;
grant all on public.student_emails, public.mail_settings, public.mail_notices to service_role;

create policy "L'administrateur gère les adresses" on public.student_emails
for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Voir les réglages des mails" on public.mail_settings
for select to authenticated using ((select private.is_admin()));
create policy "Modifier les réglages des mails" on public.mail_settings
for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Voir le suivi des mails" on public.mail_notices
for select to authenticated using ((select private.is_admin()));

-- Rien n'entre dans la file tant que les mails sont désactivés ou que l'étudiant n'a pas d'adresse :
-- activer les mails plus tard n'annonce donc pas les anciennes notes.
create function private.queue_grade_notices(for_assessment uuid, for_student uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.mail_notices (student_id, assessment_id)
  select g.student_id, g.assessment_id
  from public.grades g
  join public.assessments a on a.id = g.assessment_id and a.published_at is not null
  join public.student_emails e on e.student_id = g.student_id
  where g.assessment_id = for_assessment
    and (for_student is null or g.student_id = for_student)
    and g.score is not null
    and (select enabled from public.mail_settings)
  on conflict (student_id, assessment_id) where assessment_id is not null
  do update set created_at = now() where mail_notices.status = 'pending';
$$;

create function private.notice_published_assessment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.queue_grade_notices(new.id);
  return null;
end;
$$;
create trigger notice_published_assessment after update of published_at on public.assessments
for each row when (old.published_at is null and new.published_at is not null)
execute function private.notice_published_assessment();

create function private.notice_new_grade() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.score is not null and (tg_op = 'INSERT' or old.score is null) then
    perform private.queue_grade_notices(new.assessment_id, new.student_id);
  end if;
  return null;
end;
$$;
create trigger notice_new_grade after insert or update of score on public.grades
for each row execute function private.notice_new_grade();

create function private.notice_published_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.published_at is not null and (tg_op = 'INSERT' or old.published_at is null) then
    insert into public.mail_notices (student_id, class_id, semester)
    select e.student_id, new.class_id, new.semester
    from public.student_emails e
    where e.student_id = new.student_id and (select enabled from public.mail_settings)
    on conflict (student_id, class_id, semester) where class_id is not null and status = 'pending'
    do update set created_at = now();
  end if;
  return null;
end;
$$;
create trigger notice_published_report after insert or update of published_at on public.report_cards
for each row execute function private.notice_published_report();

-- Étudiants à prévenir maintenant. On attend cinq minutes sans nouveauté : une série de notes
-- saisies l'une après l'autre donne un seul mail, et une publication par erreur peut être annulée.
create function private.students_to_mail() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select n.student_id
  from public.mail_notices n
  where n.status = 'pending' and (select enabled from public.mail_settings)
  group by n.student_id
  having max(n.created_at) <= now() - interval '5 minutes' and max(n.next_try_at) <= now()
  order by min(n.created_at);
$$;

-- Réserve les prochains mails pendant dix minutes. Une seule ligne par étudiant.
create function public.claim_student_mails(max_mails integer) returns table (
  notice_ids bigint[], full_name text, email text, subjects text[], semesters smallint[]
)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(hashtext('claim_student_mails'));

  -- Dépublié, effacé ou sans adresse depuis : il n'y a plus rien à annoncer.
  delete from public.mail_notices n
  where n.status = 'pending' and not (
    exists (select 1 from public.student_emails e where e.student_id = n.student_id)
    and (
      exists (
        select 1 from public.grades g join public.assessments a on a.id = g.assessment_id
        where g.assessment_id = n.assessment_id and g.student_id = n.student_id
          and g.score is not null and a.published_at is not null
      )
      or exists (
        select 1 from public.report_cards r
        where r.student_id = n.student_id and r.class_id = n.class_id and r.semester = n.semester
          and r.published_at is not null
      )
    )
  );
  update public.mail_notices set status = 'expired'
  where status = 'pending' and created_at < now() - interval '3 days';

  return query
  with claimed as (
    update public.mail_notices n set next_try_at = now() + interval '10 minutes'
    where n.status = 'pending'
      and n.student_id in (select s from private.students_to_mail() s limit max_mails)
    returning n.id, n.student_id, n.assessment_id, n.semester
  )
  select array_agg(c.id order by c.id), p.full_name, e.email,
    coalesce(array_agg(distinct s.name) filter (where s.name is not null), '{}'),
    coalesce(array_agg(distinct c.semester) filter (where c.semester is not null), '{}')
  from claimed c
  join public.profiles p on p.id = c.student_id
  join public.student_emails e on e.student_id = c.student_id
  left join public.assessments a on a.id = c.assessment_id
  left join public.courses co on co.id = a.course_id
  left join public.subjects s on s.id = co.subject_id
  group by c.student_id, p.full_name, e.email;
end;
$$;

-- Appelle la fonction d'envoi seulement s'il y a quelque chose à envoyer.
-- L'adresse du projet est dans Vault, sous le nom « project_url » (voir le README).
create function private.send_due_mails() returns void
language plpgsql security definer set search_path = '' as $$
declare
  project_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
begin
  if project_url is not null and exists (select 1 from private.students_to_mail()) then
    perform net.http_post(
      url := project_url || '/functions/v1/send-mails', body := '{"action": "send"}'::jsonb,
      timeout_milliseconds := 60000
    );
  end if;
end;
$$;

revoke all on function private.queue_grade_notices(uuid, uuid), private.notice_published_assessment(),
  private.notice_new_grade(), private.notice_published_report(), private.students_to_mail(),
  private.send_due_mails(), public.claim_student_mails(integer)
from public, anon, authenticated;
grant execute on function public.claim_student_mails(integer) to service_role;

select cron.schedule('envoyer-les-mails', '* * * * *', 'select private.send_due_mails()');
