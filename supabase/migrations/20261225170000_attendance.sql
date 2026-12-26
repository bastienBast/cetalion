-- Présence signée : une feuille par séance, une signature par étudiant, puis celle du formateur.
-- Aucune écriture directe : tout passe par des fonctions qui vérifient le code, l'heure et la personne.

create table public.attendance_sheets (
  lesson_id uuid primary key references public.lessons (id) on delete cascade,
  -- Affiché en salle par le formateur. Effacé à la clôture. Les étudiants ne peuvent pas le lire.
  code text,
  opened_at timestamptz not null default now(),
  trainer_name text,
  trainer_signature text,
  closed_at timestamptz,
  constraint attendance_sheets_closed check (
    (closed_at is null and trainer_signature is null)
    or (closed_at is not null and trainer_signature is not null and trainer_name is not null and code is null)
  )
);

create table public.attendance (
  lesson_id uuid not null references public.attendance_sheets (lesson_id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  -- Copies : la feuille ne change pas si l'étudiant change de nom ou de classe.
  student_name text not null,
  class_name text not null,
  -- Tracé de la signature dans un cadre de 300 sur 100. Vide pour un absent.
  signature text,
  absent boolean not null default false,
  -- Vrai si l'étudiant a signé sur l'appareil du formateur.
  on_trainer_device boolean not null default false,
  recorded_at timestamptz not null default now(),
  primary key (lesson_id, student_id),
  constraint attendance_signed_or_absent check (absent = (signature is null))
);
create index attendance_student_id_idx on public.attendance (student_id);

-- Chaque geste est gardé, même corrigé ensuite.
create table public.attendance_log (
  id bigint generated always as identity primary key,
  lesson_id uuid not null references public.attendance_sheets (lesson_id) on delete cascade,
  student_id uuid references public.profiles (id) on delete cascade,
  action text not null check (action in ('opened', 'signed', 'absent', 'cleared', 'closed', 'reopened')),
  done_by uuid references public.profiles (id) on delete set null,
  done_at timestamptz not null default now()
);
create index attendance_log_lesson_id_idx on public.attendance_log (lesson_id);
create index attendance_log_student_id_idx on public.attendance_log (student_id);
create index attendance_log_done_by_idx on public.attendance_log (done_by);

create function private.is_lesson_trainer(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_profile() and exists (
    select 1 from public.lessons l join public.profiles p on p.id = l.trainer_id and p.is_trainer
    where l.id = target and l.trainer_id = (select auth.uid())
  );
$$;

create function private.manages_attendance(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_profile() and (private.is_admin() or private.is_lesson_trainer(target));
$$;

create function private.has_attendance(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attendance where lesson_id = target)
    or exists (select 1 from public.attendance_sheets where lesson_id = target and closed_at is not null);
$$;

-- On signe le jour même, à partir de 30 minutes avant le début.
create function private.can_sign_now(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.lessons l
    where l.id = target and not l.cancelled
      and l.held_on = (now() at time zone 'Europe/Paris')::date
      and now() at time zone 'Europe/Paris' >= l.held_on + l.starts_at - interval '30 minutes'
  );
$$;

create function private.is_signature(drawing text) returns boolean
language sql immutable set search_path = '' as $$
  select drawing is not null and char_length(drawing) between 20 and 20000 and drawing ~ '^M[ML0-9 ]+$';
$$;

-- Verrouille la feuille et refuse tout geste après la clôture.
create function private.lock_open_sheet(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  sheet public.attendance_sheets;
begin
  select * into sheet from public.attendance_sheets where lesson_id = target for update;
  if not found then
    raise exception 'La feuille de présence n''est pas ouverte.';
  end if;
  if sheet.closed_at is not null then
    raise exception 'La feuille de présence est déjà signée par le formateur.';
  end if;
end;
$$;

create function private.record_attendance(target uuid, student uuid, drawing text, trainer_device boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.attendance (lesson_id, student_id, student_name, class_name, signature, absent, on_trainer_device)
  select target, p.id, p.full_name, c.name, drawing, drawing is null, trainer_device
  from public.profiles p
  join public.enrolments e on e.student_id = p.id
  join public.lesson_classes lc on lc.class_id = e.class_id and lc.lesson_id = target
  join public.classes c on c.id = e.class_id
  where p.id = student
  on conflict (lesson_id, student_id) do update
  set signature = excluded.signature, absent = excluded.absent, on_trainer_device = excluded.on_trainer_device,
    recorded_at = now();
  if not found then
    raise exception 'Cet étudiant n''est pas dans la classe de cette séance.';
  end if;
  insert into public.attendance_log (lesson_id, student_id, action, done_by)
  values (target, student, case when drawing is null then 'absent' else 'signed' end, auth.uid());
end;
$$;

create function private.require_attendance_manager(target uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.manages_attendance(target) then
    raise exception 'Réservé au formateur de la séance et à l''administrateur.' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

-- Ouvre la feuille, ou change le code d'une feuille ouverte.
create function public.open_attendance(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  new_code text := lpad(
    ((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
begin
  perform private.require_attendance_manager(target);
  if (select trainer_id from public.lessons where id = target) is null then
    raise exception 'Indique d''abord le formateur de cette séance dans le planning.';
  end if;
  if not private.can_sign_now(target) then
    raise exception 'La signature s''ouvre le jour de la séance, à partir de 30 minutes avant le début.';
  end if;
  insert into public.attendance_sheets (lesson_id, code) values (target, new_code)
  on conflict (lesson_id) do update set code = excluded.code where attendance_sheets.closed_at is null;
  if not found then
    raise exception 'La feuille de présence est déjà signée par le formateur.';
  end if;
  insert into public.attendance_log (lesson_id, action, done_by) values (target, 'opened', auth.uid());
end;
$$;

-- L'étudiant signe depuis son compte, avec le code affiché en salle.
create function public.sign_attendance(target uuid, room_code text, drawing text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if target not in (select private.my_class_lessons()) then
    raise exception 'Cette séance n''est pas dans ton planning.' using errcode = 'insufficient_privilege';
  end if;
  perform private.lock_open_sheet(target);
  if not private.can_sign_now(target) then
    raise exception 'On ne peut signer que le jour de la séance.';
  end if;
  if room_code is distinct from (select code from public.attendance_sheets where lesson_id = target) then
    raise exception 'Ce code n''est pas le bon. Recopie celui que le formateur affiche.';
  end if;
  if not private.is_signature(drawing) then
    raise exception 'Dessine ta signature dans le cadre.';
  end if;
  if exists (
    select 1 from public.attendance where lesson_id = target and student_id = auth.uid() and signature is not null
  ) then
    raise exception 'Tu as déjà signé cette séance.';
  end if;
  perform private.record_attendance(target, auth.uid(), drawing, false);
end;
$$;

-- Pour un étudiant sans téléphone : il signe sur l'appareil du formateur, qui le voit faire.
create function public.sign_attendance_here(target uuid, student uuid, drawing text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_attendance_manager(target);
  perform private.lock_open_sheet(target);
  if not private.can_sign_now(target) then
    raise exception 'On ne peut signer que le jour de la séance.';
  end if;
  if not private.is_signature(drawing) then
    raise exception 'Dessine la signature dans le cadre.';
  end if;
  perform private.record_attendance(target, student, drawing, true);
end;
$$;

create function public.mark_absent(target uuid, students uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  student uuid;
begin
  perform private.require_attendance_manager(target);
  perform private.lock_open_sheet(target);
  foreach student in array students loop
    perform private.record_attendance(target, student, null, false);
  end loop;
end;
$$;

-- Efface une réponse donnée par erreur. L'étudiant peut de nouveau signer.
create function public.clear_attendance(target uuid, student uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_attendance_manager(target);
  perform private.lock_open_sheet(target);
  delete from public.attendance where lesson_id = target and student_id = student;
  if found then
    insert into public.attendance_log (lesson_id, student_id, action, done_by) values (target, student, 'cleared', auth.uid());
  end if;
end;
$$;

-- Le formateur signe en dernier, quand chaque étudiant a signé ou est noté absent.
create function public.close_attendance(target uuid, drawing text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_lesson_trainer(target) then
    raise exception 'Seul le formateur de la séance peut signer la feuille.' using errcode = 'insufficient_privilege';
  end if;
  perform private.lock_open_sheet(target);
  if not private.is_signature(drawing) then
    raise exception 'Dessine ta signature dans le cadre.';
  end if;
  if exists (
    select 1 from public.enrolments e join public.lesson_classes lc on lc.class_id = e.class_id and lc.lesson_id = target
    where not exists (select 1 from public.attendance a where a.lesson_id = target and a.student_id = e.student_id)
  ) then
    raise exception 'Il reste des étudiants sans réponse : fais-les signer ou note-les absents.';
  end if;
  if not exists (select 1 from public.attendance where lesson_id = target) then
    raise exception 'Il n''y a aucun étudiant sur cette feuille.';
  end if;
  update public.attendance_sheets
  set code = null, closed_at = now(), trainer_signature = drawing,
    trainer_name = (select full_name from public.profiles where id = auth.uid())
  where lesson_id = target;
  insert into public.attendance_log (lesson_id, action, done_by) values (target, 'closed', auth.uid());
end;
$$;

create function public.reopen_attendance(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.attendance_sheets
  set closed_at = null, trainer_signature = null, trainer_name = null
  where lesson_id = target and closed_at is not null;
  if found then
    insert into public.attendance_log (lesson_id, action, done_by) values (target, 'reopened', auth.uid());
  end if;
end;
$$;

create function public.delete_attendance(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from public.attendance_sheets where lesson_id = target;
end;
$$;

-- Les étudiants attendus et leurs réponses. Une fois la feuille signée, seulement ceux qui y figurent.
create function public.attendance_roster(target uuid) returns table (
  student_id uuid, student_name text, class_name text, signature text, absent boolean,
  on_trainer_device boolean, recorded_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_attendance_manager(target);
  return query
  select a.student_id, a.student_name, a.class_name, a.signature, a.absent, a.on_trainer_device, a.recorded_at
  from public.attendance a where a.lesson_id = target
  union all
  select p.id, p.full_name, c.name, null, false, false, null
  from public.lesson_classes lc
  join public.classes c on c.id = lc.class_id
  join public.enrolments e on e.class_id = lc.class_id
  join public.profiles p on p.id = e.student_id
  where lc.lesson_id = target
    and not exists (select 1 from public.attendance a where a.lesson_id = target and a.student_id = p.id)
    and not exists (select 1 from public.attendance_sheets s where s.lesson_id = target and s.closed_at is not null)
  order by 3, 2, 1;
end;
$$;

-- Pour l'étudiant : les séances à signer maintenant et ses réponses passées, sans jamais donner le code.
create function public.my_attendance() returns table (
  lesson_id uuid, held_on date, starts_at time, ends_at time, subject text, trainer text, room text,
  to_sign boolean, absent boolean, recorded_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select l.id, l.held_on, l.starts_at, l.ends_at, s.name, coalesce(sheet.trainer_name, p.full_name), l.room,
    a.signature is null and sheet.closed_at is null and private.can_sign_now(l.id)
      and l.id in (select private.my_class_lessons()),
    a.absent, a.recorded_at
  from public.attendance_sheets sheet
  join public.lessons l on l.id = sheet.lesson_id
  join public.subjects s on s.id = l.subject_id
  left join public.profiles p on p.id = l.trainer_id
  left join public.attendance a on a.lesson_id = l.id and a.student_id = (select auth.uid())
  where private.has_profile()
    and (a.student_id is not null or l.id in (select private.my_class_lessons()))
  order by l.held_on desc, l.starts_at desc;
$$;

-- Une séance émargée est une preuve : on ne la déplace pas et on ne la supprime pas depuis le planning.
-- Les suppressions confirmées par l'administrateur (classe, matière, compte) ne passent pas par le rôle « authenticated ».
create function private.protect_signed_lesson() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user = 'authenticated' and private.has_attendance(old.id) and (
    tg_op = 'DELETE'
    or (old.held_on, old.starts_at, old.ends_at, old.subject_id, old.trainer_id, old.cancelled)
      is distinct from (new.held_on, new.starts_at, new.ends_at, new.subject_id, new.trainer_id, new.cancelled)
  ) then
    raise exception 'La séance du % a une feuille de présence. L''administrateur doit d''abord supprimer cette feuille.',
      to_char(old.held_on, 'DD/MM/YYYY');
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger protect_signed_lesson before update or delete on public.lessons
for each row execute function private.protect_signed_lesson();

create function private.protect_signed_lesson_class() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user = 'authenticated'
    and private.has_attendance(case when tg_op = 'DELETE' then old.lesson_id else new.lesson_id end) then
    raise exception 'Cette séance a une feuille de présence : ses classes ne peuvent plus changer.';
  end if;
  return null;
end;
$$;
create trigger protect_signed_lesson_class after insert or delete on public.lesson_classes
for each row execute function private.protect_signed_lesson_class();

-- Les décomptes annoncés avant une suppression comptent aussi les présences.
create or replace function public.account_usage(target uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'grades', (select count(*) from public.grades where student_id = target),
    'reports', (select count(*) from public.report_cards where student_id = target),
    'appreciations', (select count(*) from public.appreciations where student_id = target),
    'courses', (select count(*) from public.courses where trainer_id = target),
    'lessons', (select count(*) from public.lessons where trainer_id = target),
    'entries', (select count(*) from public.grade_history where changed_by = target),
    'attendance', (select count(*) from public.attendance where student_id = target)
  );
$$;

create or replace function public.class_usage(target uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with own_lessons as (
    select lc.lesson_id from public.lesson_classes lc
    where lc.class_id = target and not exists (
      select 1 from public.lesson_classes other where other.lesson_id = lc.lesson_id and other.class_id <> target
    )
  )
  select jsonb_build_object(
    'students', (select count(*) from public.enrolments where class_id = target),
    'courses', (select count(*) from public.courses where class_id = target),
    'assessments', (
      select count(*) from public.assessments a join public.courses c on c.id = a.course_id where c.class_id = target
    ),
    'grades', (
      select count(*) from public.grades g
      join public.assessments a on a.id = g.assessment_id join public.courses c on c.id = a.course_id
      where c.class_id = target and (g.absent or g.score is not null)
    ),
    'reports', (select count(*) from public.report_cards where class_id = target and published_at is not null),
    'lessons', (select count(*) from own_lessons),
    'attendance', (select count(*) from public.attendance_sheets s join own_lessons o on o.lesson_id = s.lesson_id)
  );
$$;

alter table public.attendance_sheets enable row level security;
alter table public.attendance enable row level security;
alter table public.attendance_log enable row level security;
revoke all on public.attendance_sheets, public.attendance, public.attendance_log from anon, authenticated;
grant select on public.attendance_sheets, public.attendance, public.attendance_log to authenticated;
grant all on public.attendance_sheets, public.attendance, public.attendance_log to service_role;

create policy "Compte ouvert" on public.attendance_sheets as restrictive for all to authenticated
using ((select private.has_profile())) with check ((select private.has_profile()));
create policy "Compte ouvert" on public.attendance as restrictive for all to authenticated
using ((select private.has_profile())) with check ((select private.has_profile()));
create policy "Compte ouvert" on public.attendance_log as restrictive for all to authenticated
using ((select private.has_profile())) with check ((select private.has_profile()));

create policy "Voir les feuilles de ses séances" on public.attendance_sheets
for select to authenticated using ((select private.is_admin()) or private.is_lesson_trainer(lesson_id));
create policy "Voir les présences de ses séances, ou les siennes" on public.attendance
for select to authenticated
using (student_id = (select auth.uid()) or (select private.is_admin()) or private.is_lesson_trainer(lesson_id));
create policy "L'administrateur voit le suivi des gestes" on public.attendance_log
for select to authenticated using ((select private.is_admin()));

revoke all on function private.is_lesson_trainer(uuid), private.manages_attendance(uuid), private.has_attendance(uuid),
  private.can_sign_now(uuid), private.is_signature(text), private.lock_open_sheet(uuid),
  private.record_attendance(uuid, uuid, text, boolean), private.require_attendance_manager(uuid),
  private.protect_signed_lesson(), private.protect_signed_lesson_class(),
  public.open_attendance(uuid), public.sign_attendance(uuid, text, text), public.sign_attendance_here(uuid, uuid, text),
  public.mark_absent(uuid, uuid[]), public.clear_attendance(uuid, uuid), public.close_attendance(uuid, text),
  public.reopen_attendance(uuid), public.delete_attendance(uuid), public.attendance_roster(uuid), public.my_attendance()
from public, anon, authenticated;
grant execute on function private.is_lesson_trainer(uuid), private.has_attendance(uuid) to authenticated;
grant execute on function
  public.open_attendance(uuid), public.sign_attendance(uuid, text, text), public.sign_attendance_here(uuid, uuid, text),
  public.mark_absent(uuid, uuid[]), public.clear_attendance(uuid, uuid), public.close_attendance(uuid, text),
  public.reopen_attendance(uuid), public.delete_attendance(uuid), public.attendance_roster(uuid), public.my_attendance()
to authenticated;
