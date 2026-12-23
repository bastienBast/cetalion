-- Supprimer un compte sans perdre de notes : un compte utilisé est fermé, un compte vide est effacé.
-- Et suivre un étudiant qui change de classe.

alter table public.profiles add column closed_at timestamptz;

-- Un compte fermé ne voit plus rien, même si sa session est encore ouverte.
create or replace function private.has_profile() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and closed_at is null);
$$;

do $$
declare
  target text;
begin
  foreach target in array array[
    'profiles', 'classes', 'enrolments', 'subjects', 'courses', 'assessments', 'grades', 'grade_history',
    'lessons', 'lesson_classes', 'appreciations', 'report_cards', 'school'
  ] loop
    execute format(
      'create policy "Compte ouvert" on public.%I as restrictive for all to authenticated
        using ((select private.has_profile())) with check ((select private.has_profile()))',
      target
    );
  end loop;
end;
$$;

-- Ces fonctions lisent les profils sans passer par les règles : elles écartent elles-mêmes les comptes fermés.
create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and closed_at is null and (is_admin or is_trainer)
  );
$$;

create or replace function private.my_class_lessons() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select lc.lesson_id
  from public.lesson_classes lc join public.enrolments e on e.class_id = lc.class_id
  where e.student_id = (select auth.uid()) and private.has_profile();
$$;

create or replace function public.schedule_trainers() returns table (id uuid, full_name text, active boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, p.is_trainer and p.closed_at is null
  from public.profiles p
  where case
    when private.is_staff() then
      (p.is_trainer and p.closed_at is null) or exists (select 1 from public.lessons l where l.trainer_id = p.id)
    else p.id in (
      select l.trainer_id from public.lessons l where l.id in (select private.my_class_lessons())
    )
  end
  order by p.full_name;
$$;

create or replace function private.check_lesson_trainer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.trainer_id is null or (tg_op = 'UPDATE' and new.trainer_id is not distinct from old.trainer_id) then
    return new;
  end if;
  if not exists (select 1 from public.profiles where id = new.trainer_id and is_trainer and closed_at is null) then
    raise exception 'Cette personne n''est pas formateur, ou son compte est fermé.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Ce qui serait perdu ou anonyme si le compte était effacé. Les règles d'accès s'appliquent :
-- seul l'administrateur (ou le serveur) obtient un décompte complet.
create function public.account_usage(target uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'grades', (select count(*) from public.grades where student_id = target),
    'reports', (select count(*) from public.report_cards where student_id = target),
    'appreciations', (select count(*) from public.appreciations where student_id = target),
    'courses', (select count(*) from public.courses where trainer_id = target),
    'lessons', (select count(*) from public.lessons where trainer_id = target),
    'entries', (select count(*) from public.grade_history where changed_by = target)
  );
$$;
revoke all on function public.account_usage(uuid) from public, anon;
grant execute on function public.account_usage(uuid) to authenticated, service_role;

-- Ferme le compte et retire l'étudiant de sa classe, d'un seul coup. Réservée au serveur.
create function public.close_account(target uuid) returns void
language sql security invoker set search_path = '' as $$
  update public.profiles set closed_at = coalesce(closed_at, now()) where id = target;
  delete from public.enrolments where student_id = target;
$$;
revoke all on function public.close_account(uuid) from public, anon, authenticated;
grant execute on function public.close_account(uuid) to service_role;

-- Un étudiant parti garde ses appréciations modifiables là où il a été noté.
create or replace function private.is_in_course(student_id uuid, course_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.courses c join public.enrolments e on e.class_id = c.class_id
    where c.id = $2 and e.student_id = $1
  ) or exists (
    select 1 from public.grades g join public.assessments a on a.id = g.assessment_id
    where a.course_id = $2 and g.student_id = $1
  );
$$;

-- L'administrateur peut reprendre les notes d'un étudiant dans une classe qu'il a quittée.
create or replace function private.check_grade() returns trigger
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
  if tg_op = 'INSERT' and not private.is_admin() and not exists (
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

-- Chaque ligne peut porter sa propre session. Sans elle, celle choisie à l'écran s'applique.
-- Un étudiant sans « className » a quitté sa classe : ses notes sont reprises, sans l'inscrire.
create or replace function public.import_grades(payload jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  default_session text := btrim(payload ->> 'session');
  item jsonb;
  grade jsonb;
  item_session text;
  target_class uuid;
  target_course uuid;
  target_assessment uuid;
  target_student uuid;
  inserted integer;
  assessments_added integer := 0;
  grades_added integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Seul un administrateur peut importer des notes.' using errcode = 'insufficient_privilege';
  end if;

  insert into public.classes (name, session)
  select distinct on (lower(btrim(value ->> 'className')), coalesce(btrim(value ->> 'session'), default_session))
    btrim(value ->> 'className'), coalesce(btrim(value ->> 'session'), default_session)
  from (
    select value from jsonb_array_elements(payload -> 'students')
    union all
    select value from jsonb_array_elements(payload -> 'courses')
  ) named
  where value ->> 'className' is not null
  on conflict do nothing;

  for item in select value from jsonb_array_elements(payload -> 'students') loop
    select id into target_student from public.profiles where lower(login) = lower(item ->> 'login') and is_student;
    if target_student is null then
      raise exception 'Étudiant inconnu : %', item ->> 'login';
    end if;
    continue when item ->> 'className' is null;
    select id into strict target_class from public.classes
    where lower(name) = lower(btrim(item ->> 'className'))
      and session = coalesce(btrim(item ->> 'session'), default_session);
    insert into public.enrolments (student_id, class_id)
    select target_student, target_class
    where exists (select 1 from public.profiles where id = target_student and closed_at is null)
    on conflict (student_id) do nothing;
  end loop;

  insert into public.subjects (name)
  select distinct on (lower(value ->> 'subject')) value ->> 'subject'
  from jsonb_array_elements(payload -> 'courses')
  on conflict do nothing;

  insert into public.courses (class_id, subject_id, coefficient)
  select c.id, s.id, (value ->> 'coefficient')::numeric
  from jsonb_array_elements(payload -> 'courses')
  join public.classes c on lower(c.name) = lower(btrim(value ->> 'className'))
    and c.session = coalesce(btrim(value ->> 'session'), default_session)
  join public.subjects s on lower(s.name) = lower(value ->> 'subject')
  on conflict do nothing;

  for item in select value from jsonb_array_elements(payload -> 'assessments') loop
    item_session := coalesce(btrim(item ->> 'session'), default_session);
    select co.id into strict target_course
    from public.courses co
    join public.classes c on c.id = co.class_id
    join public.subjects s on s.id = co.subject_id
    where lower(c.name) = lower(btrim(item ->> 'className')) and c.session = item_session
      and lower(s.name) = lower(item ->> 'subject');

    select a.id into target_assessment
    from public.assessments a
    where a.import_key = item_session || '|' || (item ->> 'importKey')
      or (
        a.course_id = target_course
        and a.semester = (item ->> 'semester')::smallint
        and a.title = item ->> 'title'
        and a.held_on = (item ->> 'heldOn')::date
        and a.max_score = (item ->> 'maxScore')::numeric
      )
    order by (a.import_key is not null) desc
    limit 1;

    if target_assessment is null then
      insert into public.assessments (course_id, semester, title, coefficient, max_score, held_on, import_key)
      values (
        target_course,
        (item ->> 'semester')::smallint,
        item ->> 'title',
        (item ->> 'coefficient')::numeric,
        (item ->> 'maxScore')::numeric,
        (item ->> 'heldOn')::date,
        item_session || '|' || (item ->> 'importKey')
      )
      returning id into target_assessment;
      assessments_added := assessments_added + 1;
    end if;

    for grade in select value from jsonb_array_elements(item -> 'grades') loop
      select id into target_student from public.profiles
      where lower(login) = lower(grade ->> 'login') and is_student;
      if target_student is null then
        raise exception 'Étudiant inconnu : %', grade ->> 'login';
      end if;
      insert into public.grades (assessment_id, student_id, score, absent, comment)
      values (
        target_assessment,
        target_student,
        (grade ->> 'score')::numeric,
        (grade ->> 'absent')::boolean,
        grade ->> 'comment'
      )
      on conflict (assessment_id, student_id) do nothing;
      get diagnostics inserted = row_count;
      grades_added := grades_added + inserted;
    end loop;
  end loop;

  return jsonb_build_object('assessments', assessments_added, 'grades', grades_added);
end;
$$;
