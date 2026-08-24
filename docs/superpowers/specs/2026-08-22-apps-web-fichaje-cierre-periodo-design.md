# apps/web — Fichaje y cierre de periodo — Diseño

**Fecha:** 2026-08-22
**Estado:** Diseño aprobado en conversación, listo para pasar a plan de implementación.
**Origen:** Cuarto y último tramo del "esqueleto caminante" descrito en `docs/superpowers/specs/2026-08-20-crono-android-app-design.md` §6 (crear organización → invitar empleado → **el empleado ficha** → **el administrador ve el resumen liquidado**). Los dos primeros tramos ya están en producción; el tercero (aceptación de invitación) se cerró en `docs/superpowers/specs/2026-08-22-apps-web-aceptacion-invitacion-design.md`. Este documento cubre los últimos dos: fichar y liquidar.

---

## 1. Contexto

Hoy existe el motor de liquidación completo y probado en `packages/domain` (`liquidarPeriodo`, `liquidarJornada`, tasas legales, festivos, cuota mensual), y el esquema completo en Supabase (`time_entries`, `periods`, `period_summaries`, `work_policies`, `labor_rates`, `holidays`). Pero nada en `apps/web` los usa todavía — no existe ninguna ruta, página, ni referencia a estas tablas fuera del propio esquema y las pruebas del paquete de dominio.

Dos huecos concretos bloquean que cualquiera de esto funcione hoy:
- **Crear una organización no genera ninguna fila en `work_policies`.** Sin política laboral, `liquidarPeriodo` no tiene con qué calcular nada (le falta `diasSemana`, `descuentoAlmuerzo`, `valorHoraOrdinaria`).
- **No existe ninguna forma de que un empleado registre su jornada.** El diseño original suponía que esto pasaría desde la app Android, que todavía no existe — y ya hay un empleado real (`juanfe.gutierrez+aceptar@gmail.com`) que puede iniciar sesión pero no tiene nada que hacer una vez adentro.

## 2. Alcance de este diseño

**Dentro de alcance:**
- Un asistente mínimo al crear la organización que junta los 3 datos reales que el motor necesita (no 4 — la cuota mensual la calcula el motor solo a partir de la ley, no es un dato por organización).
- Que el empleado marque su jornada (ingreso, salida a almuerzo, regreso, salida) desde la web, con la hora del servidor.
- Que el owner/admin pueda ver y corregir manualmente el fichaje de cualquier empleado, con bitácora de auditoría.
- Cerrar un periodo (mes/año): liquidar a cada empleado activo con el motor real, excluyendo días incompletos sin bloquear a nadie más, y guardar el resultado.
- Una página para que el owner vea el resumen liquidado por empleado — el último paso textual del esqueleto caminante original.

**Fuera de alcance (explícitamente diferido a planes futuros):**
- El ciclo de aprobación (`borrador → enviado → aprobado`) — todo se queda en `borrador`. El esquema y las políticas RLS ya lo soportan; la interfaz para usarlo se construye después si hace falta la ceremonia.
- Resúmenes automáticos generados con IA y notificaciones (correo, Telegram) sobre el estado de horas de cada empleado — es una funcionalidad completa aparte, con su propio diseño de canal/frecuencia, no algo para meter de paso aquí.
- Leer `labor_rates` de la base de datos — se usa el valor por defecto del paquete (`TASAS_COLOMBIA`), ya garantizado idéntico por una prueba existente (`seed-consistency.test.ts`). Revisar esto si algún día hace falta corregir una tasa sin desplegar código.
- Editar una `work_policy` existente (solo se crea una vez, al crear la organización) — un cambio de salario o de días laborales queda para un plan posterior.
- La app Android — este diseño resuelve el fichaje **desde la web**, que funciona igual de bien desde el celular (responsive) sin esperar la app nativa.
- Multi-organización para un mismo empleado (una persona que sea `empleado` en más de una organización a la vez) — se asume el caso común de una sola organización por empleado; el `orgId` se pasa explícito en cada llamada para no adivinarlo, pero no hay selector de organización en la UI de fichaje.
- **Riesgo aceptado, identificado en la revisión final de esta rama:** "hora del servidor" en `/marcar` (§3.2) solo se aplica a nivel de ruta — RLS permite que un empleado edite su propia fila de `time_entries` mientras siga en `borrador`, y ninguna ruta de este plan avanza el `estado` más allá de `borrador`, así que la ventana nunca se cierra. Un empleado con acceso a la consola del navegador podría reescribir sus propias horas directamente contra Supabase. Aceptado por ahora porque el ciclo de aprobación (arriba) ya está diferido a propósito y cerraría este hueco; si se necesita un cierre parcial antes de esa UI completa, la mitigación más barata es que `/marcar` marque `estado: 'enviado'` en la marca de `salida`, bloqueando el día ya completo contra ediciones del empleado.
- **Riesgo aceptado, identificado en la misma revisión:** `cerrarPeriodo` liquida "cada empleado activo" sin mirar `employees.fecha_ingreso`/`fecha_retiro` — un empleado activo que nunca fichó ese mes igual recibe crédito por los festivos no trabajados del mes completo. Aceptado tal cual está escrito el alcance arriba ("cada empleado activo"); revisar si en la práctica se contratan/retiran empleados a mitad de mes con la frecuencia suficiente para justificar el filtro.

## 3. Arquitectura: el flujo completo

```
1. Owner crea la organización (ruta existente, ampliada)
     ──▶ POST /api/organizations
          body: { nombre, salarioMensual, diasSemana, descuentoAlmuerzo }
          - crea organizations + membership owner (comportamiento actual, sin cambios)
          - valorHoraOrdinaria = salarioMensual / cuotaMensual(mesActual, añoActual)
          - inserta work_policies { orgId, vigenteDesde: hoy, vigenteHasta: null,
            diasSemana, descuentoAlmuerzo, valorHoraOrdinaria }

2. Empleado ficha (página /bienvenida, ampliada)
     ──▶ POST /api/time-entries/marcar
          body: { orgId, tipo: 'ingreso'|'salida_almuerzo'|'regreso_almuerzo'|'salida' }
          - resuelve employee_id desde la sesión (memberships), nunca del body
          - hora = now() del servidor, nunca la del dispositivo
          - valida orden secuencial (ver §6); upsert sobre la fila de hoy

3. Owner revisa y corrige (página /dashboard/periodos/[orgId], nueva)
     ──▶ GET /api/time-entries?orgId=&mes=&anio=
          - RLS decide el alcance: owner/admin ve todos, empleado solo lo propio
     ──▶ PUT /api/time-entries
          body: { orgId, employeeId, fecha, ingreso, salidaAlmuerzo, regresoAlmuerzo, salida }
          - solo owner/admin; upsert por (employee_id, fecha)
          - escribe audit_log { entidad: 'time_entries', entidad_id, antes, despues, actor }

4. Owner cierra el periodo (misma página)
     ──▶ POST /api/periods/close
          body: { orgId, mes, anio }
          - por cada empleado activo: intenta liquidarJornada día por día,
            excluye los que fallan (incompletos), liquidarPeriodo con el resto
          - upsert periods (abierto→cerrado) + period_summaries por empleado
          - se puede volver a llamar para recalcular tras una corrección
     ──▶ GET /api/periods?orgId=&mes=&anio=
          - trae el periodo (si existe) y sus resúmenes, para pintar la tabla
```

## 4. Componentes

| Archivo | Tipo | Responsabilidad |
|---|---|---|
| `apps/web/app/api/organizations/route.ts` | Modificado | Además de crear la organización, inserta la primera `work_policies`. |
| `apps/web/app/dashboard/page.tsx` | Modificado | El formulario de crear organización gana 3 campos. |
| `apps/web/app/api/time-entries/marcar/route.ts` | Nuevo (Route Handler) | El empleado marca su propia jornada de hoy, con validación de orden. |
| `apps/web/app/api/time-entries/route.ts` | Nuevo (Route Handler) | `GET` (lista, RLS-scoped) y `PUT` (corrección del owner/admin, con auditoría). |
| `apps/web/app/bienvenida/page.tsx` | Modificado | Gana los 4 botones de fichaje sobre el día de hoy. |
| `apps/web/lib/periods/cerrarPeriodo.ts` | Nuevo (módulo de orquestación) | Junta política + festivos + fichajes, llama a `liquidarPeriodo` por empleado, excluye días incompletos, guarda `period_summaries`. La pieza más probada de este plan. |
| `apps/web/app/api/periods/close/route.ts` | Nuevo (Route Handler) | `POST`, owner/admin, envoltorio delgado sobre `cerrarPeriodo`. |
| `apps/web/app/api/periods/route.ts` | Nuevo (Route Handler) | `GET`, trae un periodo (si existe) y sus resúmenes. |
| `apps/web/app/dashboard/periodos/[orgId]/page.tsx` | Nuevo (página cliente) | Selector de mes/año, tabla por empleado (horas, valor, días incompletos), edición inline, botón de cierre. |

No se toca `middleware.ts`. `/api/me` no cambia.

## 5. Sesión y datos

- **Offset horario:** Colombia fijo, `-300` minutos, no configurable por organización todavía (mismo valor que ya usan las pruebas del motor).
- **Festivos:** se leen de `holidays` (país `'CO'`) filtrados al rango del mes — nunca del paquete, porque la tabla es la que se puede corregir sin desplegar.
- **Tasas legales:** valor por defecto del paquete (`TASAS_COLOMBIA`), no se lee `labor_rates` — decisión explícita de esta etapa (ver §2).
- **`employee_id` nunca viaja en el body de `POST /api/time-entries/marcar`** — se resuelve siempre desde `memberships` del usuario autenticado, para que nadie pueda fichar en nombre de otro.
- **Ningún cliente (service_role) nuevo** — todas las rutas usan `crearClienteServidor()`, sesión + RLS, igual que el resto de la app.
- **`work_policies.cuota_mensual`** se deja sin usar (columna nullable, no se escribe) — nada en el motor la consume; documentado en el propio código para que quede claro que no es un olvido.

## 6. Manejo de errores

- **Fichaje del empleado — validación de orden, no sobrescritura silenciosa:**
  - `ingreso`: falla si ya existe una fila de hoy con `ingreso` puesto.
  - `salida_almuerzo`: exige `ingreso` puesto y `salida_almuerzo`/`salida` vacíos.
  - `regreso_almuerzo`: exige `salida_almuerzo` puesto y `regreso_almuerzo` vacío.
  - `salida`: exige `ingreso` puesto; si `salida_almuerzo` está puesto, exige que `regreso_almuerzo` también lo esté (para no dejar entrar un almuerzo a medias).
  - Cualquier violación → 400 con un mensaje claro ("Ya marcaste tu ingreso hoy a las...", "Debes marcar tu regreso de almuerzo primero"). Una corrección real pasa por `PUT /api/time-entries` (owner/admin), no por volver a fichar.
- **Corrección del owner (`PUT /api/time-entries`):** deliberadamente más permisiva — escribe lo que el owner confirme, sin la validación secuencial del empleado. Si el resultado sigue siendo inconsistente, el cierre de periodo lo detecta como incompleto (ver abajo) — doble red, no doble bloqueo.
- **Cierre de periodo — nunca bloquea por un empleado o un día malo:** por cada empleado, se intenta `liquidarJornada` día por día primero; los que fallan (falta ingreso/salida, orden cronológico incorrecto, lo que el motor ya valide) se excluyen del cálculo de ese empleado y se listan en `diasIncompletos` — el resto de empleados, y el resto de los días del mismo empleado, se liquidan sin problema. El endpoint es idempotente: cerrar dos veces recalcula y sobrescribe.
- **Errores reales de Postgres/Supabase:** `console.error` server-side, mensaje genérico al cliente — mismo criterio de siempre en este proyecto.

## 7. Testing

Mismo criterio que todos los planes anteriores: Supabase real, sin mocks, TDD.

- `POST /api/organizations` (ampliado): el valor de hora ordinaria calculado coincide con `salarioMensual / cuotaMensual(...)`.
- `POST /api/time-entries/marcar`: casos de éxito secuenciales (los 4 en orden) y de rechazo (fuera de orden, dos veces el mismo campo, almuerzo a medias antes de salida).
- `GET /api/time-entries`: mismo patrón RLS ya usado en `employees-list.test.ts` — owner ve todos, empleado ve solo lo propio.
- `PUT /api/time-entries`: el owner corrige y queda la fila en `audit_log` con `antes`/`despues`; un empleado (no owner/admin) no puede.
- `cerrarPeriodo` (el módulo de orquestación, la parte más probada de todo el plan): organización con política real + festivos + varios empleados, algunos con días completos y otros con días incompletos mezclados — verifica que `period_summaries` coincida con lo que `liquidarPeriodo` calcularía a mano sobre los mismos datos limpios, que `diasIncompletos` liste exactamente las fechas excluidas, y que cerrar dos veces (tras corregir un día) recalcule correctamente.
- `POST /api/periods/close` / `GET /api/periods`: envoltorios delgados — prueban la autorización (owner/admin) y que devuelven lo que `cerrarPeriodo` produjo, sin repetir toda su lógica.
- Páginas (`/bienvenida` con botones, `/dashboard/periodos/[orgId]`): sin prueba automatizada, mismo criterio de siempre — verificación manual al final: un empleado real (`juanfe.gutierrez+aceptar@gmail.com`, ya con sesión activa desde el plan anterior) ficha un día completo de verdad, el owner lo revisa, corrige algo a propósito para probar la edición, y cierra el periodo viendo el resultado en la página.

## 8. Próximo paso

Con este diseño aprobado, invocar la skill `writing-plans` para generar el plan de implementación detallado. Es un plan más grande que los anteriores (probablemente 8 tareas, no 4-5) porque cierra el último tramo completo del esqueleto caminante de una sola vez — fichar y liquidar son, por diseño, la misma pieza vertical.
