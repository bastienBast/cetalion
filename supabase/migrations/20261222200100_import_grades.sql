-- Import en une seule transaction : tout est enregistré, ou rien.
-- La fonction agit avec les droits de l'appelant, donc les règles d'accès s'appliquent.

create function public.import_grades(payload jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  class_session text := btrim(payload ->> 'session');
  item jsonb;
  grade jsonb;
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
  select distinct on (lower(btrim(value))) btrim(value), class_session
  from jsonb_array_elements_text(payload -> 'classes')
  on conflict do nothing;

  for item in select value from jsonb_array_elements(payload -> 'students') loop
    select id into target_student from public.profiles where lower(login) = lower(item ->> 'login') and is_student;
    if target_student is null then
      raise exception 'Étudiant inconnu : %', item ->> 'login';
    end if;
    select id into strict target_class from public.classes
    where lower(name) = lower(item ->> 'className') and session = class_session;
    insert into public.enrolments (student_id, class_id) values (target_student, target_class)
    on conflict (student_id) do nothing;
  end loop;

  insert into public.subjects (name)
  select distinct on (lower(value ->> 'subject')) value ->> 'subject'
  from jsonb_array_elements(payload -> 'courses')
  on conflict do nothing;

  insert into public.courses (class_id, subject_id, coefficient)
  select c.id, s.id, (value ->> 'coefficient')::numeric
  from jsonb_array_elements(payload -> 'courses')
  join public.classes c on lower(c.name) = lower(value ->> 'className') and c.session = class_session
  join public.subjects s on lower(s.name) = lower(value ->> 'subject')
  on conflict do nothing;

  for item in select value from jsonb_array_elements(payload -> 'assessments') loop
    select co.id into strict target_course
    from public.courses co
    join public.classes c on c.id = co.class_id
    join public.subjects s on s.id = co.subject_id
    where lower(c.name) = lower(item ->> 'className') and c.session = class_session
      and lower(s.name) = lower(item ->> 'subject');

    select a.id into target_assessment
    from public.assessments a
    where a.import_key = class_session || '|' || (item ->> 'importKey')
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
        class_session || '|' || (item ->> 'importKey')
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
revoke all on function public.import_grades(jsonb) from public, anon;
grant execute on function public.import_grades(jsonb) to authenticated;
