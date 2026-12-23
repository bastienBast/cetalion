-- Appréciation d'un étudiant dans une matière, pour un semestre.
create table public.appreciations (
  course_id uuid not null references public.courses (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  semester smallint not null check (semester between 1 and 4),
  comment text not null check (char_length(comment) <= 180),
  primary key (course_id, student_id, semester)
);
create index appreciations_student_id_idx on public.appreciations (student_id);

-- Un bulletin publié garde une copie complète de son contenu : une note corrigée ensuite ne le change pas.
create table public.report_cards (
  student_id uuid not null references public.profiles (id) on delete restrict,
  class_id uuid not null references public.classes (id) on delete restrict,
  semester smallint not null check (semester between 1 and 4),
  comment text not null default '' check (char_length(comment) <= 800),
  content jsonb,
  published_at timestamptz,
  primary key (student_id, class_id, semester),
  check ((content is null) = (published_at is null))
);
create index report_cards_class_id_idx on public.report_cards (class_id, semester);

create function private.is_in_course(student_id uuid, course_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.courses c join public.enrolments e on e.class_id = c.class_id
    where c.id = $2 and e.student_id = $1
  );
$$;
revoke all on function private.is_in_course(uuid, uuid) from public, anon;
grant execute on function private.is_in_course(uuid, uuid) to authenticated;

alter table public.appreciations enable row level security;
alter table public.report_cards enable row level security;
revoke all on public.appreciations, public.report_cards from anon, authenticated;
grant select, insert, update on public.appreciations, public.report_cards to authenticated;
grant all on public.appreciations, public.report_cards to service_role;

create policy "Voir les appréciations de ses cours" on public.appreciations
for select to authenticated using ((select private.is_admin()) or private.teaches(course_id));
create policy "Écrire une appréciation" on public.appreciations
for insert to authenticated
with check (((select private.is_admin()) or private.teaches(course_id)) and private.is_in_course(student_id, course_id));
create policy "Corriger une appréciation" on public.appreciations
for update to authenticated
using ((select private.is_admin()) or private.teaches(course_id))
with check (((select private.is_admin()) or private.teaches(course_id)) and private.is_in_course(student_id, course_id));

create policy "Voir ses bulletins publiés" on public.report_cards
for select to authenticated
using ((select private.is_admin()) or (student_id = (select auth.uid()) and published_at is not null));
create policy "Préparer un bulletin" on public.report_cards
for insert to authenticated with check ((select private.is_admin()));
create policy "Publier ou rouvrir un bulletin" on public.report_cards
for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- Coordonnées imprimées sur les bulletins. Une seule ligne, remplie depuis l'écran d'administration.
create table public.school (
  only_row boolean primary key default true check (only_row),
  name text not null default '',
  address text not null default '',
  postal_city text not null default '',
  signing_city text not null default '',
  email text not null default '',
  phone text not null default '',
  legal text not null default ''
);
insert into public.school default values;
alter table public.school enable row level security;
revoke all on public.school from anon, authenticated;
grant select, update on public.school to authenticated;
grant all on public.school to service_role;
create policy "Voir les coordonnées" on public.school
for select to authenticated using ((select private.is_admin()));
create policy "Modifier les coordonnées" on public.school
for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
