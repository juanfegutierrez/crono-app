-- Mismo defecto que 20260821120001 corrigió en organizations.created_by, pero
-- en las otras dos columnas que apuntan a auth.users: periods.cerrado_por y
-- audit_log.actor quedaron sin acción ON DELETE (NO ACTION), así que borrar un
-- usuario que hubiera cerrado un periodo o dejado cualquier rastro en el log de
-- auditoría fallaría con "Database error deleting user".
--
-- Todavía no hay código que escriba esas columnas (el cierre de periodos aún no
-- está cableado), así que el defecto no se ha manifestado — pero se corrige
-- antes de que lo haga. Nulificarlas es seguro: a diferencia de
-- organizations.created_by, que la política `es_creador_de` sí consume, ninguna
-- política RLS lee periods.cerrado_por ni audit_log.actor, de modo que perder el
-- rastro de quién hizo la acción no le abre acceso a nadie. Bloquear el borrado
-- del usuario, en cambio, no es aceptable.
alter table periods
  drop constraint periods_cerrado_por_fkey,
  add constraint periods_cerrado_por_fkey
    foreign key (cerrado_por) references auth.users(id) on delete set null;

alter table audit_log
  drop constraint audit_log_actor_fkey,
  add constraint audit_log_actor_fkey
    foreign key (actor) references auth.users(id) on delete set null;
