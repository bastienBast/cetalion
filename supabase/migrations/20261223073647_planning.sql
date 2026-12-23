-- Planning en dates réelles : séances, classes concernées et droits d'accès.

create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete restrict,
  trainer_id uuid references public.profiles (id) on delete set null,
  held_on date not null,
  starts_at time not null,
  ends_at time not null,
  room text not null default '',
  cancelled boolean not null default false,
  -- Commun aux séances créées ensemble par une répétition.
  series_id uuid,
  constraint lessons_ends_after_start check (ends_at > starts_at)
);
create index lessons_held_on_idx on public.lessons (held_on);
create index lessons_subject_id_idx on public.lessons (subject_id);
create index lessons_trainer_id_idx on public.lessons (trainer_id);
create index lessons_series_id_idx on public.lessons (series_id, held_on);

create table public.lesson_classes (
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  class_id uuid not null references public.classes (id) on delete restrict,
  primary key (lesson_id, class_id)
);
create index lesson_classes_class_id_idx on public.lesson_classes (class_id);

create function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles where id = (select auth.uid()) and (is_admin or is_trainer)
  );
$$;

create function private.my_class_lessons() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select lc.lesson_id
  from public.lesson_classes lc join public.enrolments e on e.class_id = lc.class_id
  where e.student_id = (select auth.uid());
$$;

create function private.check_lesson_trainer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.trainer_id is null or (tg_op = 'UPDATE' and new.trainer_id is not distinct from old.trainer_id) then
    return new;
  end if;
  if not exists (select 1 from public.profiles where id = new.trainer_id and is_trainer) then
    raise exception 'Cette personne n''est pas formateur.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger check_lesson_trainer before insert or update on public.lessons
for each row execute function private.check_lesson_trainer();

revoke all on function private.is_staff(), private.my_class_lessons(), private.check_lesson_trainer()
from public, anon, authenticated;
grant execute on function private.is_staff(), private.my_class_lessons() to authenticated;

alter table public.lessons enable row level security;
alter table public.lesson_classes enable row level security;
revoke all on public.lessons, public.lesson_classes from anon, authenticated;
grant select, insert, update, delete on public.lessons, public.lesson_classes to authenticated;
grant all on public.lessons, public.lesson_classes to service_role;

-- L'administrateur et tous les formateurs gèrent l'ensemble du planning.
create policy "Voir le planning de sa classe, ou tout pour l'équipe" on public.lessons
for select to authenticated
using ((select private.is_staff()) or id in (select private.my_class_lessons()));
create policy "Ajouter une séance" on public.lessons
for insert to authenticated with check ((select private.is_staff()));
create policy "Modifier une séance" on public.lessons
for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "Supprimer une séance" on public.lessons
for delete to authenticated using ((select private.is_staff()));

create policy "Voir les classes des séances visibles" on public.lesson_classes
for select to authenticated
using ((select private.is_staff()) or lesson_id in (select private.my_class_lessons()));
create policy "Ajouter une classe à une séance" on public.lesson_classes
for insert to authenticated with check ((select private.is_staff()));
create policy "Retirer une classe d'une séance" on public.lesson_classes
for delete to authenticated using ((select private.is_staff()));

-- Les profils restent fermés : seul le nom des formateurs utiles au planning est donné.
create function public.schedule_trainers() returns table (id uuid, full_name text, active boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, p.is_trainer
  from public.profiles p
  where case
    when private.is_staff() then
      p.is_trainer or exists (select 1 from public.lessons l where l.trainer_id = p.id)
    else p.id in (
      select l.trainer_id from public.lessons l where l.id in (select private.my_class_lessons())
    )
  end
  order by p.full_name;
$$;

create function public.create_lessons(
  on_dates date[], from_time time, to_time time, for_subject uuid, by_trainer uuid, for_classes uuid[], in_room text
) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  dates date[] := array(select distinct d from unnest(on_dates) d where d is not null order by d);
  series uuid := case when cardinality(dates) > 1 then gen_random_uuid() end;
  lesson uuid;
  day date;
begin
  if not private.is_staff() then
    raise exception 'Accès refusé.' using errcode = 'insufficient_privilege';
  end if;
  if cardinality(dates) = 0 then
    raise exception 'Choisis au moins une date.';
  end if;
  if cardinality(dates) > 60 then
    raise exception 'Une répétition est limitée à 60 séances.';
  end if;
  if coalesce(cardinality(for_classes), 0) = 0 then
    raise exception 'Choisis au moins une classe.';
  end if;
  foreach day in array dates loop
    insert into public.lessons (subject_id, trainer_id, held_on, starts_at, ends_at, room, series_id)
    values (for_subject, by_trainer, day, from_time, to_time, btrim(in_room), series)
    returning id into lesson;
    insert into public.lesson_classes (lesson_id, class_id)
    select lesson, c from (select distinct unnest(for_classes) c) chosen;
  end loop;
  return cardinality(dates);
end;
$$;

-- Avec « following », les séances suivantes de la même répétition se décalent du même nombre de jours.
create function public.update_lesson(
  target uuid, following boolean, on_date date, from_time time, to_time time,
  for_subject uuid, by_trainer uuid, for_classes uuid[], in_room text
) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  current_lesson public.lessons;
  targets uuid[];
begin
  if not private.is_staff() then
    raise exception 'Accès refusé.' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(cardinality(for_classes), 0) = 0 then
    raise exception 'Choisis au moins une classe.';
  end if;
  select * into current_lesson from public.lessons where id = target;
  if not found then
    raise exception 'Cette séance n''existe plus. Recharge la page.';
  end if;
  targets := array(
    select l.id from public.lessons l
    where l.id = target
      or (following and l.series_id = current_lesson.series_id and l.held_on >= current_lesson.held_on)
  );
  update public.lessons l
  set held_on = l.held_on + (on_date - current_lesson.held_on), starts_at = from_time, ends_at = to_time,
    subject_id = for_subject, trainer_id = by_trainer, room = btrim(in_room)
  where l.id = any (targets);
  delete from public.lesson_classes where lesson_id = any (targets) and class_id <> all (for_classes);
  insert into public.lesson_classes (lesson_id, class_id)
  select t, c from unnest(targets) t cross join (select distinct unnest(for_classes) c) chosen
  on conflict do nothing;
  return cardinality(targets);
end;
$$;

-- Séances déjà prévues au même moment avec le même formateur, la même salle ou une même classe.
-- Pour une modification, « moving » et « following » écartent les séances que l'on déplace.
create function public.lesson_conflicts(
  on_dates date[], from_time time, to_time time, by_trainer uuid, for_classes uuid[], in_room text,
  moving uuid default null, following boolean default false
) returns table (
  held_on date, starts_at time, ends_at time, subject text, same_trainer boolean, same_room boolean, same_classes text[]
)
language sql stable security invoker set search_path = '' as $$
  with moved as (
    select l.id, l.held_on, origin.held_on as origin_date
    from public.lessons origin
    join public.lessons l on l.id = origin.id
      or (following and l.series_id = origin.series_id and l.held_on >= origin.held_on)
    where origin.id = moving
  ), days as (
    select unnest(on_dates) as day
    union
    select m.held_on + (on_dates[1] - m.origin_date) from moved m
  ), overlapping as (
    select l.*,
      coalesce(l.trainer_id = by_trainer, false) as same_trainer,
      btrim(in_room) <> '' and lower(btrim(l.room)) = lower(btrim(in_room)) as same_room,
      array(
        select c.name from public.lesson_classes lc join public.classes c on c.id = lc.class_id
        where lc.lesson_id = l.id and lc.class_id = any (for_classes) order by c.name
      ) as same_classes
    from public.lessons l
    where l.held_on in (select day from days)
      and not l.cancelled
      and l.starts_at < to_time and l.ends_at > from_time
      and l.id not in (select m.id from moved m)
  )
  select o.held_on, o.starts_at, o.ends_at, s.name, o.same_trainer, o.same_room, o.same_classes
  from overlapping o join public.subjects s on s.id = o.subject_id
  where o.same_trainer or o.same_room or cardinality(o.same_classes) > 0
  order by o.held_on, o.starts_at;
$$;

revoke all on function public.schedule_trainers(),
  public.create_lessons(date[], time, time, uuid, uuid, uuid[], text),
  public.update_lesson(uuid, boolean, date, time, time, uuid, uuid, uuid[], text),
  public.lesson_conflicts(date[], time, time, uuid, uuid[], text, uuid, boolean)
from public, anon;
grant execute on function public.schedule_trainers(),
  public.create_lessons(date[], time, time, uuid, uuid, uuid[], text),
  public.update_lesson(uuid, boolean, date, time, time, uuid, uuid, uuid[], text),
  public.lesson_conflicts(date[], time, time, uuid, uuid[], text, uuid, boolean)
to authenticated;
