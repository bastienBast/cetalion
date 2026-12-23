-- Remet une copie dans une base qui a déjà les tables (migrations appliquées).
-- ATTENTION : tout ce que contient la base est remplacé par la copie.
--   psql "ADRESSE_DE_LA_BASE" -v copie=cetalion.sql -f sauvegarde/restaurer.sql
\set ON_ERROR_STOP on
begin;
select format('truncate table %s cascade', string_agg(format('%I.%I', schemaname, tablename), ', '))
from pg_tables where schemaname = 'public' \gexec
delete from auth.users;
-- Sans les contrôles ni l'historique automatique, qui modifieraient les notes copiées.
set local session_replication_role = replica;
\i :copie
commit;
