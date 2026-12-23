-- Une annonce reste en attente quatorze jours : le temps de valider un domaine ou de régler une panne de Brevo.

create or replace function public.claim_student_mails(max_mails integer) returns table (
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
  where status = 'pending' and created_at < now() - interval '14 days';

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
