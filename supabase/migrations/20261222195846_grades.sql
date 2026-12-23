-- Comptes, classes, évaluations et notes, avec leurs droits d'accès.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  login text not null check (login ~ '^[A-Za-z0-9._-]{2,40}$'),
  full_name text not null check (btrim(full_name) <> ''),
  is_admin boolean not null default false,
  is_trainer boolean not null default false,
  is_student boolean not null default false,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index profiles_login_key on public.profiles (lower(login));

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  session text not null check (btrim(session) <> '')
);
create unique index classes_name_session_key on public.classes (lower(name), session);

create table public.enrolments (
  student_id uuid primary key references public.profiles (id) on delete cascade,
  class_id uuid not null references public.classes (id) on delete restrict
);
create index enrolments_class_id_idx on public.enrolments (class_id);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> '')
);
create unique index subjects_name_key on public.subjects (lower(name));

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete restrict,
  subject_id uuid not null references public.subjects (id) on delete restrict,
  trainer_id uuid references public.profiles (id) on delete set null,
  coefficient numeric(5, 2) not null default 1 check (coefficient > 0),
  unique (class_id, subject_id)
);
create index courses_subject_id_idx on public.courses (subject_id);
create index courses_trainer_id_idx on public.courses (trainer_id);

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete restrict,
  semester smallint not null check (semester between 1 and 4),
  title text not null check (btrim(title) <> ''),
  coefficient numeric(5, 2) not null default 1 check (coefficient > 0),
  max_score numeric(5, 2) not null default 20 check (max_score > 0),
  held_on date not null default current_date,
  published_at timestamptz,
  import_key text unique
);
create index assessments_course_id_semester_idx on public.assessments (course_id, semester);

create table public.grades (
  assessment_id uuid not null references public.assessments (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete restrict,
  score numeric(5, 2) check (score >= 0),
  absent boolean not null default false,
  comment text not null default '',
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (assessment_id, student_id),
  check (not (absent and score is not null))
);
create index grades_student_id_idx on public.grades (student_id);

-- Sans clé étrangère : l'historique survit à la suppression d'une évaluation.
create table public.grade_history (
  id bigint generated always as identity primary key,
  assessment_id uuid not null,
  student_id uuid not null,
  old_score numeric(5, 2),
  old_absent boolean,
  new_score numeric(5, 2),
  new_absent boolean,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index grade_history_assessment_id_idx on public.grade_history (assessment_id, student_id);

-- Fonctions utilisées par les règles d'accès. « security definer » évite qu'une règle
-- en appelle une autre sans fin.

create function private.has_profile() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()));
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and is_admin);
$$;

create function private.teaches(course_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.courses c
    join public.profiles p on p.id = c.trainer_id and p.is_trainer
    where c.id = $1 and c.trainer_id = (select auth.uid())
  );
$$;

create function private.can_manage_assessment(assessment_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or exists (
    select 1 from public.assessments a where a.id = $1 and private.teaches(a.course_id)
  );
$$;

create function private.teaches_class(class_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.courses c where c.class_id = $1 and private.teaches(c.id));
$$;

create function private.teaches_student(student_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrolments e where e.student_id = $1 and private.teaches_class(e.class_id)
  ) or exists (
    select 1
    from public.grades g
    join public.assessments a on a.id = g.assessment_id
    where g.student_id = $1 and private.teaches(a.course_id)
  );
$$;

create function private.is_published(assessment_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.assessments where id = $1 and published_at is not null);
$$;

create function private.has_own_grade(assessment_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.grades g where g.assessment_id = $1 and g.student_id = (select auth.uid())
  );
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- Contrôles et historique des notes.

create function private.check_grade() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  target record;
begin
  select a.max_score, c.class_id into target
  from public.assessments a join public.courses c on c.id = a.course_id
  where a.id = new.assessment_id;

  if new.score > target.max_score then
    raise exception 'La note dépasse le barème de l''évaluation.' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' and not exists (
    select 1 from public.enrolments e where e.student_id = new.student_id and e.class_id = target.class_id
  ) and not exists (
    select 1 from public.grades g where g.assessment_id = new.assessment_id and g.student_id = new.student_id
  ) then
    raise exception 'Cet étudiant n''est pas dans la classe évaluée.' using errcode = 'check_violation';
  end if;

  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
create trigger check_grade before insert or update on public.grades
for each row execute function private.check_grade();

create function private.record_grade_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.grade_history (assessment_id, student_id, new_score, new_absent, changed_by)
    values (new.assessment_id, new.student_id, new.score, new.absent, auth.uid());
  elsif tg_op = 'DELETE' then
    insert into public.grade_history (assessment_id, student_id, old_score, old_absent, changed_by)
    values (old.assessment_id, old.student_id, old.score, old.absent, auth.uid());
  elsif (old.score, old.absent) is distinct from (new.score, new.absent) then
    insert into public.grade_history
      (assessment_id, student_id, old_score, old_absent, new_score, new_absent, changed_by)
    values (new.assessment_id, new.student_id, old.score, old.absent, new.score, new.absent, auth.uid());
  end if;
  return null;
end;
$$;
create trigger record_grade_change after insert or update or delete on public.grades
for each row execute function private.record_grade_change();

create function private.check_assessment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.course_id <> old.course_id then
    raise exception 'Une évaluation ne peut pas changer de matière.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.grades g where g.assessment_id = new.id and g.score > new.max_score) then
    raise exception 'Une note dépasse déjà ce barème.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger check_assessment before update on public.assessments
for each row execute function private.check_assessment();

revoke all on function private.check_grade(), private.record_grade_change(), private.check_assessment()
from public, anon, authenticated;

-- Droits. Rien n'est ouvert sans connexion.

alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.enrolments enable row level security;
alter table public.subjects enable row level security;
alter table public.courses enable row level security;
alter table public.assessments enable row level security;
alter table public.grades enable row level security;
alter table public.grade_history enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
grant update (full_name, is_admin, is_trainer, is_student) on public.profiles to authenticated;
grant insert, update, delete on public.classes, public.enrolments, public.subjects, public.courses,
  public.assessments to authenticated;
grant insert, update on public.grades to authenticated;
grant all on all tables in schema public to service_role;
grant usage on all sequences in schema public to service_role;

create policy "Voir son profil, ses étudiants, ou tous pour l'administrateur" on public.profiles
for select to authenticated
using (id = (select auth.uid()) or (select private.is_admin()) or private.teaches_student(id));
create policy "L'administrateur modifie les profils" on public.profiles
for update to authenticated
using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "Voir les classes" on public.classes
for select to authenticated using ((select private.has_profile()));
create policy "Ajouter une classe" on public.classes
for insert to authenticated with check ((select private.is_admin()));
create policy "Modifier une classe" on public.classes
for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Supprimer une classe" on public.classes
for delete to authenticated using ((select private.is_admin()));

create policy "Voir les matières" on public.subjects
for select to authenticated using ((select private.has_profile()));
create policy "Ajouter une matière" on public.subjects
for insert to authenticated with check ((select private.is_admin()));
create policy "Modifier une matière" on public.subjects
for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Supprimer une matière" on public.subjects
for delete to authenticated using ((select private.is_admin()));

create policy "Voir les cours" on public.courses
for select to authenticated using ((select private.has_profile()));
create policy "Ajouter un cours" on public.courses
for insert to authenticated with check ((select private.is_admin()));
create policy "Modifier un cours" on public.courses
for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Supprimer un cours" on public.courses
for delete to authenticated using ((select private.is_admin()));

create policy "Voir les inscriptions utiles" on public.enrolments
for select to authenticated
using (student_id = (select auth.uid()) or (select private.is_admin()) or private.teaches_class(class_id));
create policy "Inscrire un étudiant" on public.enrolments
for insert to authenticated with check ((select private.is_admin()));
create policy "Changer un étudiant de classe" on public.enrolments
for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Retirer un étudiant d'une classe" on public.enrolments
for delete to authenticated using ((select private.is_admin()));

create policy "Voir les évaluations" on public.assessments
for select to authenticated
using (
  (select private.is_admin())
  or private.teaches(course_id)
  or (published_at is not null and private.has_own_grade(id))
);
create policy "Créer une évaluation" on public.assessments
for insert to authenticated with check ((select private.is_admin()) or private.teaches(course_id));
create policy "Modifier une évaluation" on public.assessments
for update to authenticated
using ((select private.is_admin()) or private.teaches(course_id))
with check ((select private.is_admin()) or private.teaches(course_id));
create policy "Supprimer une évaluation" on public.assessments
for delete to authenticated using ((select private.is_admin()) or private.teaches(course_id));

create policy "Voir les notes" on public.grades
for select to authenticated
using (
  private.can_manage_assessment(assessment_id)
  or (student_id = (select auth.uid()) and private.is_published(assessment_id))
);
create policy "Saisir une note" on public.grades
for insert to authenticated with check (private.can_manage_assessment(assessment_id));
create policy "Corriger une note" on public.grades
for update to authenticated
using (private.can_manage_assessment(assessment_id))
with check (private.can_manage_assessment(assessment_id));

create policy "Voir l'historique de ses évaluations" on public.grade_history
for select to authenticated using (private.can_manage_assessment(assessment_id));

-- Appelée par une personne qui vient de choisir son propre mot de passe.
create function public.mark_password_changed() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set must_change_password = false where id = (select auth.uid());
$$;
revoke all on function public.mark_password_changed() from public, anon;
grant execute on function public.mark_password_changed() to authenticated;
