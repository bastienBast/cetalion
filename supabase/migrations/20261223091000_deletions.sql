-- Suppression définitive des classes, des matières et des comptes, avec ce qu'ils contiennent.
-- Les décomptes servent à annoncer ce qui sera perdu avant la confirmation.

create function private.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_admin() and private.has_profile()) then
    raise exception 'Réservé à l''administrateur.' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

create function public.class_usage(target uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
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
    'lessons', (
      select count(*) from public.lesson_classes lc
      where lc.class_id = target and not exists (
        select 1 from public.lesson_classes other where other.lesson_id = lc.lesson_id and other.class_id <> target
      )
    )
  );
$$;

-- Les comptes des étudiants restent. Une séance commune à une autre classe aussi.
create function public.delete_class(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from public.lessons l
  where exists (select 1 from public.lesson_classes lc where lc.lesson_id = l.id and lc.class_id = target)
    and not exists (select 1 from public.lesson_classes lc where lc.lesson_id = l.id and lc.class_id <> target);
  delete from public.lesson_classes where class_id = target;
  delete from public.report_cards where class_id = target;
  delete from public.assessments a using public.courses c where c.id = a.course_id and c.class_id = target;
  delete from public.courses where class_id = target;
  delete from public.enrolments where class_id = target;
  delete from public.classes where id = target;
end;
$$;

create function public.course_usage(target uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'assessments', (select count(*) from public.assessments where course_id = target),
    'grades', (
      select count(*) from public.grades g join public.assessments a on a.id = g.assessment_id
      where a.course_id = target and (g.absent or g.score is not null)
    ),
    'appreciations', (select count(*) from public.appreciations where course_id = target)
  );
$$;

-- Retire une matière d'une classe. Les bulletins déjà publiés gardent leur copie.
create function public.delete_course(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from public.assessments where course_id = target;
  delete from public.courses where id = target;
end;
$$;

-- Supprime une matière de la liste commune, avec ses séances. Refusé tant qu'une classe l'utilise.
create function public.delete_subject(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if exists (select 1 from public.courses where subject_id = target) then
    raise exception 'Retire d''abord cette matière des classes qui l''utilisent.' using errcode = 'P0001';
  end if;
  delete from public.lessons where subject_id = target;
  delete from public.subjects where id = target;
end;
$$;

-- Efface ce qui empêche la suppression d'un compte, y compris l'historique de ses notes. Réservée au serveur,
-- qui supprime ensuite le compte : le reste disparaît avec lui.
create function public.erase_account_data(target uuid) returns void
language sql security invoker set search_path = '' as $$
  delete from public.grades where student_id = target;
  delete from public.grade_history where student_id = target;
  delete from public.report_cards where student_id = target;
$$;

revoke all on function private.require_admin(), public.class_usage(uuid), public.delete_class(uuid),
  public.course_usage(uuid), public.delete_course(uuid), public.delete_subject(uuid), public.erase_account_data(uuid)
from public, anon, authenticated;
grant execute on function public.class_usage(uuid), public.delete_class(uuid), public.course_usage(uuid),
  public.delete_course(uuid), public.delete_subject(uuid)
to authenticated;
grant execute on function public.erase_account_data(uuid) to service_role;
