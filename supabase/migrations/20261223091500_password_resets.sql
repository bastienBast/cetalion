-- « Mot de passe oublié » : le serveur vérifie ici qu'un lien peut partir. Le lien lui-même
-- (usage unique, valable une heure) est créé et contrôlé par Supabase Auth.

comment on table public.student_emails is
  'Adresse mail d''un compte, quel que soit son rôle. Les étudiants y reçoivent leurs nouveautés, et tous le lien de mot de passe oublié.';

create table public.password_resets (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index password_resets_user_id_idx on public.password_resets (user_id);
create index password_resets_created_at_idx on public.password_resets (created_at);

-- Aucune règle d'accès : seul le serveur lit et écrit cette table.
alter table public.password_resets enable row level security;
revoke all on public.password_resets from anon, authenticated;
grant all on public.password_resets to service_role;

-- Enregistre la demande et renvoie le destinataire. Ne renvoie rien si le compte est inconnu, fermé,
-- sans adresse, ou si une limite est atteinte : trois liens par heure et par compte, cinquante par jour
-- en tout, pour qu'un abus n'épuise pas les 300 mails quotidiens de Brevo.
create function public.claim_password_reset(for_login text) returns table (login text, full_name text, email text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  target uuid;
begin
  perform pg_advisory_xact_lock(hashtext('claim_password_reset'));
  delete from public.password_resets where created_at < now() - interval '1 day';

  select p.id into target
  from public.profiles p join public.student_emails e on e.student_id = p.id
  where lower(p.login) = lower(btrim(for_login)) and p.closed_at is null;

  if target is null
    or (select count(*) from public.password_resets) >= 50
    or (select count(*) from public.password_resets
        where user_id = target and created_at > now() - interval '1 hour') >= 3
  then
    return;
  end if;

  insert into public.password_resets (user_id) values (target);
  return query
  select p.login, p.full_name, e.email
  from public.profiles p join public.student_emails e on e.student_id = p.id
  where p.id = target;
end;
$$;
revoke all on function public.claim_password_reset(text) from public, anon, authenticated;
grant execute on function public.claim_password_reset(text) to service_role;
