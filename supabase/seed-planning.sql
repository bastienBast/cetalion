-- Séances fictives : quatre semaines passées ou en cours, huit à venir. À lancer après seed.sql.
do $$
declare
  monday date := date_trunc('week', current_date)::date;
  slot record;
  lesson uuid;
  series uuid;
begin
  for slot in
    select * from (values
      (0, time '08:30', time '10:30', 'Comptabilité', 'BTS CG1', 'B12'),
      (0, time '13:30', time '15:30', 'Droit', 'BTS GPME1', 'A03'),
      (1, time '10:45', time '12:15', 'Anglais', 'BTS CG1', 'A03'),
      (1, time '14:00', time '17:00', 'Comptabilité', 'BTS GPME1', 'B12'),
      (3, time '09:00', time '11:00', 'Droit', 'BTS CG1', 'A03'),
      (3, time '09:00', time '11:00', 'Anglais', 'BTS GPME1', 'B12'),
      (4, time '08:30', time '12:00', 'Comptabilité', 'BTS CG1', 'B12')
    ) as t (day, starts_at, ends_at, subject, class_name, room)
  loop
    series := gen_random_uuid();
    for week in -3..8 loop
      insert into public.lessons (subject_id, trainer_id, held_on, starts_at, ends_at, room, series_id, cancelled)
      select s.id, c.trainer_id, monday + week * 7 + slot.day, slot.starts_at, slot.ends_at, slot.room, series,
        week = 1 and slot.day = 1 and slot.class_name = 'BTS CG1'
      from public.courses c
      join public.subjects s on s.id = c.subject_id and s.name = slot.subject
      join public.classes k on k.id = c.class_id and k.name = slot.class_name
      returning id into lesson;
      insert into public.lesson_classes (lesson_id, class_id)
      select lesson, id from public.classes where name = slot.class_name;
    end loop;
  end loop;

  -- Un cours commun aux deux classes.
  for week in 0..8 loop
    insert into public.lessons (subject_id, trainer_id, held_on, starts_at, ends_at, room)
    select s.id, p.id, monday + week * 7 + 2, '09:00', '12:00', 'Amphi'
    from public.subjects s, public.profiles p where s.name = 'Droit' and p.login = 'formateur1'
    returning id into lesson;
    insert into public.lesson_classes (lesson_id, class_id)
    select lesson, id from public.classes where name in ('BTS CG1', 'BTS GPME1');
  end loop;
end;
$$;
