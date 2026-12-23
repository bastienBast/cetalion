-- Seule fonction ouverte sans connexion. Le site l'appelle chaque jour pour que la base gratuite
-- ne se mette pas en pause. Elle ne lit aucune donnée.
create function public.ping() returns boolean
language sql stable set search_path = '' as $$ select true $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
