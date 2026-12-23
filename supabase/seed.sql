-- Données fictives pour le développement et les tests. Aucun vrai nom.
-- Le mot de passe local est « cetalion-local ». Pour un autre environnement :
--   select set_config('app.seed_password', '...', false);  avant ce fichier, dans la même session.

create or replace function pg_temp.create_account(
  account_login text, account_name text, admin boolean, trainer boolean, student boolean
) returns uuid language plpgsql as $$
declare
  account_id uuid := gen_random_uuid();
  account_email text := lower(account_login) || '@comptes.cetalion.invalid';
  seed_password text := coalesce(nullif(current_setting('app.seed_password', true), ''), 'cetalion-local');
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', account_id, 'authenticated', 'authenticated', account_email,
    extensions.crypt(seed_password, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
  values (
    gen_random_uuid(), account_id, account_id::text, 'email',
    jsonb_build_object('sub', account_id::text, 'email', account_email, 'email_verified', true), now(), now()
  );
  insert into public.profiles (id, login, full_name, is_admin, is_trainer, is_student, must_change_password)
  values (account_id, account_login, account_name, admin, trainer, student, false);
  return account_id;
end;
$$;

do $$
declare
  trainers uuid[];
  first_class uuid;
  second_class uuid;
  subject_ids uuid[];
  course uuid;
  assessment uuid;
  student uuid;
  course_index integer := 0;
begin
  perform pg_temp.create_account('admin', 'Alix Administration', true, false, false);
  trainers := array[
    pg_temp.create_account('formateur1', 'Camille Exemple', false, true, false),
    pg_temp.create_account('formateur2', 'Dominique Modèle', false, true, false)
  ];
  insert into public.classes (name, session) values ('BTS CG1', '2026/2028') returning id into first_class;
  insert into public.classes (name, session) values ('BTS GPME1', '2026/2028') returning id into second_class;

  for i in 1..12 loop
    insert into public.enrolments values
      (pg_temp.create_account('E' || (100 + i), 'Étudiant Fictif ' || lpad(i::text, 2, '0'), false, false, true), first_class),
      (pg_temp.create_account('E' || (200 + i), 'Étudiante Fictive ' || lpad(i::text, 2, '0'), false, false, true), second_class);
  end loop;

  with added as (
    insert into public.subjects (name) values ('Comptabilité'), ('Droit'), ('Anglais') returning id
  ) select array_agg(id) into subject_ids from added;

  for i in 1..3 loop
    for course in
      insert into public.courses (class_id, subject_id, trainer_id, coefficient)
      values
        (first_class, subject_ids[i], trainers[1 + i % 2], 5 - i),
        (second_class, subject_ids[i], trainers[1 + (i + 1) % 2], 5 - i)
      returning id
    loop
      course_index := course_index + 1;
      for current_semester in 1..2 loop
        insert into public.assessments (course_id, semester, title, coefficient, held_on, published_at)
        values (
          course, current_semester, 'Contrôle ' || current_semester, current_semester,
          date '2026-10-05' + current_semester * 28,
          case when current_semester = 1 then now() end
        ) returning id into assessment;
        for student in
          select e.student_id from public.enrolments e join public.courses c on c.class_id = e.class_id
          where c.id = course
        loop
          insert into public.grades (assessment_id, student_id, score)
          select assessment, student, 8 + ((right(p.login, 2)::integer * 3 + course_index * 5 + current_semester) % 23) * 0.5
          from public.profiles p where p.id = student;
        end loop;
      end loop;
    end loop;
  end loop;

  insert into public.appreciations (course_id, student_id, semester, comment)
  select c.id, e.student_id, 1, 'Travail sérieux et régulier.'
  from public.courses c
  join public.enrolments e on e.class_id = c.class_id
  join public.subjects s on s.id = c.subject_id and s.name <> 'Anglais';

  update public.school set
    name = 'CFA Exemple', address = '1 rue du Modèle', postal_city = '63000 Clermont-Ferrand',
    signing_city = 'Clermont-Ferrand', email = 'contact@exemple.invalid', phone = '00 00 00 00 00',
    legal = 'Établissement fictif, données de test';
end;
$$;
