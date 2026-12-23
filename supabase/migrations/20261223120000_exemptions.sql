-- Un étudiant peut être dispensé d'un examen : ni note, ni absence, et rien sur son bulletin.
-- Sans danger pour la version précédente de l'application, qui ignore cette colonne.

alter table public.grades add column exempt boolean not null default false;
alter table public.grades add constraint grades_exempt_check check (not (exempt and (absent or score is not null)));

alter table public.grade_history add column old_exempt boolean, add column new_exempt boolean;

create or replace function private.record_grade_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.grade_history (assessment_id, student_id, new_score, new_absent, new_exempt, changed_by)
    values (new.assessment_id, new.student_id, new.score, new.absent, new.exempt, auth.uid());
  elsif tg_op = 'DELETE' then
    insert into public.grade_history (assessment_id, student_id, old_score, old_absent, old_exempt, changed_by)
    values (old.assessment_id, old.student_id, old.score, old.absent, old.exempt, auth.uid());
  elsif (old.score, old.absent, old.exempt) is distinct from (new.score, new.absent, new.exempt) then
    insert into public.grade_history
      (assessment_id, student_id, old_score, old_absent, old_exempt, new_score, new_absent, new_exempt, changed_by)
    values (
      new.assessment_id, new.student_id, old.score, old.absent, old.exempt, new.score, new.absent, new.exempt, auth.uid()
    );
  end if;
  return null;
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
      insert into public.grades (assessment_id, student_id, score, absent, exempt, comment)
      values (
        target_assessment,
        target_student,
        (grade ->> 'score')::numeric,
        (grade ->> 'absent')::boolean,
        coalesce((grade ->> 'exempt')::boolean, false),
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
