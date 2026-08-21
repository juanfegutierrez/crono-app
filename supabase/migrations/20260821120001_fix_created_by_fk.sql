-- Hallazgo real, encontrado durante la verificación manual del plan de
-- apps/web: organizations.created_by no tenía acción ON DELETE, así que
-- borrar un usuario que hubiera creado alguna organización fallaba con
-- "Database error deleting user" en vez de completarse. Se corrige a
-- `on delete set null`: perder el rastro de quién creó la organización es
-- aceptable; bloquear el borrado del usuario no lo es.
--
-- periods.cerrado_por y audit_log.actor arrastran exactamente el mismo
-- defecto (no son un patrón correcto que esta migración copie); se corrigen
-- en 20260821120002_fix_more_created_by_fks.sql.
alter table organizations
  drop constraint organizations_created_by_fkey,
  add constraint organizations_created_by_fkey
    foreign key (created_by) references auth.users(id) on delete set null;
