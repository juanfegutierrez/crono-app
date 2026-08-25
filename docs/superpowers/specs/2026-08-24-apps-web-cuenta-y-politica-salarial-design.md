# Cuenta y política salarial — diseño

**Fecha:** 2026-08-24
**Estado:** Diseño aprobado en conversación, pendiente de revisión final del usuario antes de pasar a plan de implementación.

## 1. Contexto

Con el esqueleto caminante completo (`docs/superpowers/plans/2026-08-22-apps-web-fichaje-cierre-periodo.md`), quedan tres huecos funcionales básicos en `apps/web` que no bloquearon el esqueleto pero sí bloquean que cualquier persona real use la app sin ayuda manual del desarrollador:

- No existe forma de cerrar sesión desde la interfaz.
- No existe forma de recuperar una contraseña olvidada — durante la verificación manual del plan anterior, esto obligó a resetear contraseñas a mano vía `service_role`, dos veces, en producción.
- El salario y los días laborales de una organización solo se definen una vez, al crearla (`POST /api/organizations`). No hay forma de corregirlos después sin tocar la base de datos directamente.

Este plan cierra los tres. No es un cambio de arquitectura — reutiliza exactamente los patrones ya establecidos (páginas por organización, versionado por fecha vigente/hasta, el flujo de hash-fragment ya usado en `/aceptar-invitacion`).

## 2. Alcance de este diseño

**Dentro de alcance:**
- Un botón de cerrar sesión en `/dashboard` y `/bienvenida`.
- Flujo de "olvidé mi contraseña": pedir el correo, recibir un enlace, poner una contraseña nueva.
- Una página para que el owner/admin edite el salario mensual, los días laborales y el descuento de almuerzo de su organización, con historial versionado (nunca sobrescribe una política ya usada para cerrar un periodo).

**Fuera de alcance (explícitamente diferido):**
- Cambiar el correo de una cuenta.
- Que un owner invite a otro owner/admin (los roles de gestión se asignan hoy solo al crear la organización).
- Editar `regla_domingo`/`regla_festivo` de `work_policies` (existen en el esquema con su valor por defecto; no hay UI para ninguna organización todavía, y no es parte de este hueco).
- Cualquier cosa de la app Android o del ciclo de aprobación — temas completamente aparte, ver `docs/superpowers/specs/2026-08-20-crono-android-app-design.md` y la sección "Fuera de alcance" del plan de fichaje/cierre.

**Riesgo aceptado, identificado en la revisión de la Task 4 y corregido parcialmente en la revisión final de este plan:**
- **`PUT /api/organizations/work-policy` no está protegido contra dos envíos concurrentes** (dos pestañas, o un reintento de red) — ambos podrían leer la misma política vigente y ambos insertar una fila nueva, dejando dos filas sin `vigente_hasta`. Esto rompe `GET`/`PUT` para esa organización (PostgREST responde con error de "más de una fila" en vez de elegir una al azar) hasta una corrección manual en la base de datos — un fallo visible y ruidoso, no silencioso. **Corrección aplicada en la revisión final:** `cerrarPeriodo.ts` ahora desempata por `created_at` descendente (`.order('created_at', {ascending: false})` después de `.order('vigente_desde', {ascending: false})`), así que si esta carrera llega a ocurrir *antes* de que se rompa `GET`/`PUT` visiblemente, un cierre de periodo en esa ventana ya usa la política más reciente, no una elegida al azar — el camino de nómina silenciosa que hacía este riesgo más grave queda cerrado. Sigue aceptado porque: (a) la página de configuración (`/dashboard/configuracion/[orgId]`) ya deshabilita el botón de guardar mientras la petición está en curso, cerrando el caso de un solo doble-clic en una sola pestaña; (b) este proyecto ya acepta esta misma clase de riesgo en otro sitio (`/marcar`, ver el plan de fichaje/cierre) sin una restricción a nivel de base de datos; (c) la corrección completa (un índice único parcial en `work_policies`) es un cambio de esquema sobre un proyecto de Supabase compartido, más grande que lo que amerita esta tarea puntual. Revisar si se necesita un índice único parcial (`create unique index ... on work_policies(org_id) where vigente_hasta is null`) si este caso llega a ocurrir en la práctica.

## 3. Arquitectura: los tres flujos

```
A. Cerrar sesión (botón en /dashboard y /bienvenida)
     ──▶ supabase.auth.signOut() (cliente de navegador)
     ──▶ router.push('/')

B. Recuperar contraseña
   1. /olvide-contrasena — formulario de correo
        ──▶ supabase.auth.resetPasswordForEmail(correo, { redirectTo: '.../restablecer-contrasena' })
   2. Supabase manda el correo. El enlace llega con la sesión en el
      fragmento de la URL (#access_token=...), igual que el enlace de
      invitación — nunca como query param que una ruta de servidor
      pueda leer (ver spec de aceptación de invitación, sección de
      hallazgo real).
   3. /restablecer-contrasena — parsea el fragmento en el cliente,
      llama supabase.auth.setSession() con esos tokens, muestra un
      formulario de contraseña nueva
        ──▶ supabase.auth.updateUser({ password })
        ──▶ redirige a / con la sesión ya activa

C. Editar política salarial (/dashboard/configuracion/[orgId], nueva)
     ──▶ GET /api/organizations/work-policy?orgId=...
          - trae la política vigente hoy (vigente_hasta IS NULL)
          - misma convención de query param que ya usan
            GET /api/time-entries y GET /api/periods (nunca [orgId]
            como segmento de ruta, para no introducir un segundo
            estilo de API en el mismo proyecto)
     ──▶ PUT /api/organizations/work-policy
          body: { orgId, salarioMensual, diasSemana, descuentoAlmuerzo }
          - solo owner/admin
          - rechaza si el periodo (mes/año de hoy, fecha Colombia) de
            esta organización ya está en estado 'cerrado' — la nueva
            política siempre entra en vigencia hoy, así que el único
            periodo cerrado que puede quedar corrompido por el cambio
            es el del mes actual; los meses pasados ya cerrados quedan
            fuera de rango de la nueva vigente_desde y no corren
            riesgo (evita que un futuro recálculo de ese periodo use
            la tarifa nueva en vez de la vigente en su momento)
          - cierra la política vigente (vigente_hasta = ayer, fecha
            Colombia) e inserta una nueva (vigente_desde = hoy,
            mismo cálculo de valorHoraOrdinaria que ya usa
            POST /api/organizations)
```

## 4. Componentes

| Archivo | Tipo | Responsabilidad |
|---|---|---|
| `apps/web/app/dashboard/page.tsx` | Modificado | Botón "Cerrar sesión". |
| `apps/web/app/bienvenida/page.tsx` | Modificado | Botón "Cerrar sesión". |
| `apps/web/app/page.tsx` (login) | Modificado | Enlace "¿Olvidaste tu contraseña?". |
| `apps/web/app/olvide-contrasena/page.tsx` | Nuevo | Formulario de correo, llama a `resetPasswordForEmail`. |
| `apps/web/app/restablecer-contrasena/page.tsx` | Nuevo | Parsea el fragmento, `setSession`, formulario de contraseña nueva. |
| `apps/web/app/dashboard/configuracion/[orgId]/page.tsx` | Nuevo | Ver/editar la política salarial vigente. |
| `apps/web/app/api/organizations/work-policy/route.ts` | Nuevo | `GET`/`PUT` de la política salarial, con la regla de periodos cerrados. |
| `apps/web/lib/colombia-fecha.ts` | Nuevo | Extrae a un solo lugar `OFFSET_COLOMBIA_MINUTOS`, `fechaHoyColombia`, `isoADatetimeLocal`/`horaColombia` — hoy duplicados en 6 archivos (ver hallazgo de la revisión final del plan anterior). Este plan es la oportunidad para hacerlo, ya que `PUT work-policy` necesita la misma fecha-de-Colombia que los otros cinco sitios. |

## 5. Sesión y datos

Los tres flujos comparten un principio ya establecido en este proyecto: nunca confiar en el reloj/URL del cliente para nada que la seguridad o la nómina dependan. `resetPasswordForEmail`/`setSession` usan el SDK oficial de Supabase, no lógica hecha a mano. La regla de "no tocar un periodo cerrado" en `PUT work-policy` se decide en el servidor, consultando `periods` directamente — nunca confiando en que el cliente mande la fecha correcta.

`GET work-policy` no necesita RLS especial nueva — `work_policies_select` ya existe y permite a cualquier miembro de la organización leer sus políticas (usado ya por `cerrarPeriodo`). `PUT work-policy` es una ruta de servidor con `crearClienteServidor()`, igual que todas las demás — nunca `service_role`.

## 6. Manejo de errores

- `PUT work-policy` con un periodo cerrado en conflicto: 400 con un mensaje explícito ("Ya cerraste el periodo de agosto 2026 con la política actual; no puedes cambiar la tarifa desde antes de esa fecha").
- `resetPasswordForEmail` nunca revela si el correo existe o no (mismo mensaje de éxito genérico en ambos casos) — evita enumerar cuentas reales, un problema de seguridad básico para cualquier flujo de recuperación de contraseña.
- `setSession` con un enlace ya usado o expirado: mismo patrón de mensaje ya usado en `/aceptar-invitacion` ("Enlace no válido o expirado").

## 7. Testing

- `PUT work-policy`: prueba que un owner cierra la vigente e inserta la nueva (fechas correctas), prueba que un empleado recibe 403, prueba que un intento con un periodo cerrado en conflicto recibe 400 y no toca la base de datos.
- `GET work-policy`: prueba de que devuelve la política vigente (RLS ya cubierto por pruebas existentes de `work_policies_select`).
- Cerrar sesión y recuperar contraseña: **sin prueba automatizada realista** para el flujo completo (igual que la aceptación de invitación) — el enlace real de Supabase no se puede generar limpiamente en un test unitario. Se verifica a mano con un correo real, siguiendo la misma disciplina que ya costó encontrar el bug de PKCE/hash-fragment la vez pasada: no basta con construir la URL a mano en la prueba.
- El helper `colombia-fecha.ts` extraído sí lleva pruebas unitarias directas (no dependen de Supabase) — es la primera vez que este helper se prueba de forma aislada en vez de indirectamente a través de cada ruta que lo usa.

## 8. Próximo paso

Con este diseño aprobado, el siguiente paso es invocar la skill `writing-plans` para generar el plan de implementación detallado.
