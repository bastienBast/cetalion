-- Un compte fermé ne reçoit plus de mail : son adresse est effacée. Il ne lit pas non plus les tables des mails.

create or replace function public.close_account(target uuid) returns void
language sql security invoker set search_path = '' as $$
  update public.profiles set closed_at = coalesce(closed_at, now()) where id = target;
  delete from public.enrolments where student_id = target;
  delete from public.student_emails where student_id = target;
$$;

create policy "Compte ouvert" on public.student_emails as restrictive for all to authenticated
using ((select private.has_profile())) with check ((select private.has_profile()));
create policy "Compte ouvert" on public.mail_settings as restrictive for all to authenticated
using ((select private.has_profile())) with check ((select private.has_profile()));
create policy "Compte ouvert" on public.mail_notices as restrictive for all to authenticated
using ((select private.has_profile())) with check ((select private.has_profile()));
