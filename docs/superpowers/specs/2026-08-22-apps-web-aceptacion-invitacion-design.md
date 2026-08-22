# apps/web — Aceptación de invitación del empleado — Diseño

**Fecha:** 2026-08-22
**Estado:** Diseño aprobado en conversación, listo para pasar a plan de implementación.
**Origen:** Tercer tramo del "esqueleto caminante" descrito en `docs/superpowers/specs/2026-08-20-crono-android-app-design.md` §6 (crear organización → invitar empleado → **el empleado ficha** → el administrador ve el resumen). Este documento cubre el paso que falta antes de que el fichaje tenga sentido: que el empleado invitado pueda aceptar su invitación, poner contraseña, y entrar a la app. Explícitamente diferido por `docs/superpowers/plans/2026-08-21-apps-web-empleados.md` en su sección "Al terminar".

> **Corrección post-implementación (2026-08-22):** todo lo que este documento dice sobre `GET /auth/confirm` + `verifyOtp({token_hash, type})` — no solo las secciones 3-6, también la §7 (Testing), en la parte que describe pruebas automatizadas de `/auth/confirm` como estrategia — describe un mecanismo que resultó estar mal fundamentado y **nunca se llegó a usar en producción**. La verificación manual con un correo de invitación real reveló que `inviteUserByEmail` no puede usar PKCE (la propia documentación del SDK de Supabase lo dice: quien envía la invitación nunca es el mismo navegador que la acepta), así que el enlace real pasa primero por el propio `/verify` de Supabase, que verifica el token en su servidor y redirige con la sesión en el **fragmento** de la URL (`#access_token=...&refresh_token=...`) — nunca como `?token_hash=...`. Un fragmento nunca llega al servidor, así que `/auth/confirm` jamás podía verlo. **El diseño real y final:** `redirectTo` apunta directo a `/aceptar-invitacion`, que detecta la sesión leyendo el fragmento del lado del cliente (`setSession` manual — la detección automática de `@supabase/ssr` en este proyecto fuerza PKCE y de hecho *lanza* un error ante un fragmento implícito, así que ni siquiera era una detección silenciosamente ausente) y maneja también el caso de enlace vencido/inválido (`#error=...`). `/auth/confirm`, `/auth/confirm-error` y su prueba se eliminaron por completo — no representan ningún camino real. El resto de este documento (secciones 3-6, y la parte de la §7 sobre pruebas de `/auth/confirm`) describe el diseño *original*, no el final; se deja sin reescribir como registro de la decisión y su corrección, pero no es la fuente de verdad de cómo funciona el código.

---

## 1. Contexto

Hoy `POST /api/employees/invite` ya crea la fila de `employees`, la membresía, y envía la invitación real por correo vía `admin.auth.admin.inviteUserByEmail` (ZeptoMail, confirmado funcionando en producción). Pero el enlace de ese correo no tiene a dónde ir: no se pasa `redirectTo`, así que cae al Site URL por defecto, que hoy no tiene ninguna página capaz de completar el flujo. Dos invitaciones reales ya están pendientes de aceptar (`juanfe.gutierrez@gmail.com` y `juanfe.gutierrez+prueba@gmail.com`), dejadas así a propósito para probar este flujo en cuanto exista.

Tampoco existe ninguna noción de "vista de empleado" — hoy `/dashboard` asume que quien entra es owner/admin (muestra "crear organización"). Un empleado que hoy lograra iniciar sesión (si tuviera contraseña, que no tiene) vería una pantalla que no le corresponde.

## 2. Alcance de este diseño

**Dentro de alcance:**
- La ruta que recibe el token del correo de invitación y activa la sesión.
- La página donde el empleado invitado pone su contraseña por primera vez.
- Una página de bienvenida mínima para el rol `empleado` — sin fichaje todavía, eso es el plan siguiente.
- El enrutamiento por rol necesario para que un empleado no aterrice en la vista de owner/admin y viceversa.
- Manejo del caso de enlace inválido/expirado/ya usado.

**Fuera de alcance (explícitamente diferido):**
- Ver la jornada propia o cualquier dato de `time_entries` — no existe la tabla poblada de fichajes todavía; es el plan siguiente.
- Reenviar una invitación vencida (el owner tendría que invitar de nuevo a mano, con el mismo email — `employees` no tiene política de DELETE, así que esto ya es un caso conocido y aceptado desde el plan anterior).
- Cambio de contraseña posterior (recuperar contraseña olvidada) — es un flujo distinto (`type: 'recovery'`, no `'invite'`), no bloquea esta primera etapa.
- Endurecer el enrutamiento por rol a nivel de middleware — se decidió explícitamente el chequeo simple por página para esta etapa (ver §5).

## 3. Arquitectura: el flujo completo

```
1. Owner invita (ya existe) ──▶ POST /api/employees/invite
                                  ahora pasa redirectTo: `${origin}/auth/confirm`
                                  a admin.auth.admin.inviteUserByEmail(email, { redirectTo })

2. Empleado hace clic en el enlace del correo
                                  ──▶ GET /auth/confirm?token_hash=...&type=invite

3. /auth/confirm (Route Handler, nuevo)
     - crearClienteServidor() (sesión+cookies, NUNCA service_role)
     - supabase.auth.verifyOtp({ token_hash, type })
     - éxito  → redirect a /aceptar-invitacion   (cookies de sesión ya puestas)
     - fallo  → redirect a /auth/confirm-error   (sin sesión)

4. /aceptar-invitacion (página cliente, nueva)
     - si no hay sesión (auth.getUser() vacío) → redirect a /login
     - formulario: contraseña + confirmación
     - auth.updateUser({ password })
     - éxito → router.push('/bienvenida')
     - error → se muestra authError.message tal cual (mismo criterio que login/page.tsx hoy)

5. /bienvenida (página cliente, nueva)
     - GET /api/me (ya existe, sin cambios)
     - si ALGUNA membresía es rol owner/admin → redirect a /dashboard
     - si no → muestra: "¡Listo! Ya tienes acceso a {organizaciones}.
       Pronto podrás fichar tu jornada aquí."

6. /dashboard (modificado)
     - GET /api/me (ya existe, sin cambios)
     - si NINGUNA membresía es rol owner/admin → redirect a /bienvenida
     - (comportamiento existente sin cambios en el resto)
```

Regla de empate ya decidida: un usuario `empleado` en una organización y `owner`/`admin` en otra aterriza en `/dashboard`, no en `/bienvenida` — gana la vista de gestión.

## 4. Componentes

| Archivo | Tipo | Responsabilidad |
|---|---|---|
| `apps/web/app/auth/confirm/route.ts` | Route Handler (nuevo) | Recibe `token_hash`+`type`, llama `verifyOtp` con el cliente de sesión, redirige según éxito/fallo. Único punto de entrada del enlace de correo. |
| `apps/web/app/aceptar-invitacion/page.tsx` | Página cliente (nueva) | Formulario de contraseña nueva. Exige sesión ya activa. |
| `apps/web/app/auth/confirm-error/page.tsx` | Página estática (nueva) | "Este enlace ya no es válido, pide una nueva invitación." Sin lógica, sin datos. |
| `apps/web/app/bienvenida/page.tsx` | Página cliente (nueva) | Mensaje de bienvenida para `empleado`; redirige a `/dashboard` si detecta owner/admin. |
| `apps/web/app/dashboard/page.tsx` | Modificado | Agrega la redirección simétrica a `/bienvenida`. |
| `apps/web/app/api/employees/invite/route.ts` | Modificado (1 línea) | Pasa `redirectTo` a `inviteUserByEmail`. |

No se toca `middleware.ts` ni `/api/me` — ninguno de los dos necesita cambios para este diseño.

## 5. Sesión y datos

- `verifyOtp` usa siempre `crearClienteServidor()` — el mismo cliente de sesión que ya usa toda la app. El token del correo de invitación *es* la prueba de identidad de Supabase; no hace falta `service_role` en ningún punto de este flujo.
- `/aceptar-invitacion` no vuelve a tocar el token — solo llama `auth.updateUser({ password })` sobre la sesión que ya dejaron las cookies. Si no hay sesión, redirige a `/login` (no es un error, es solo "no llegaste por el camino correcto").
- `/bienvenida` y `/dashboard` comparten la misma fuente de verdad (`GET /api/me`, que ya devuelve `rol` por membresía) — no hace falta ningún dato nuevo del backend.
- Enrutamiento por rol: chequeo simple en cada página vía `/api/me` + `useEffect` + `router.push`, no en el middleware — decisión explícita para esta etapa, dado el tamaño actual del producto. Se puede endurecer más adelante si hace falta.

## 6. Manejo de errores

- Token expirado, ya usado, o inválido en `/auth/confirm` → `verifyOtp` falla → redirect a `/auth/confirm-error`, sin crear sesión. El error real de Supabase se registra con `console.error` server-side, nunca se expone crudo.
- Contraseña débil u otro error de `updateUser` en `/aceptar-invitacion` → se muestra `authError.message` directamente (es un error de validación de auth orientado al usuario, mismo criterio que ya aplica `login/page.tsx` — distinto de los errores crudos de Postgres/RLS, que sí se enmascaran).
- `/aceptar-invitacion` sin sesión → redirect silencioso a `/login`.

## 7. Testing

Mismo criterio que los planes anteriores: Supabase real, sin mocks, sin gastar cupo de envío de correo real en cada corrida.

- **`/auth/confirm` (automatizado):** los tests generan un enlace real sin enviarlo, vía `admin.auth.admin.generateLink({ type: 'invite', email })` (devuelve `properties.hashed_token`), e invocan el Route Handler exportado directamente (mismo patrón ya usado en la corrección final del plan de empleados: jar de cookies + `next/headers` mockeado). Casos: token válido → redirect a `/aceptar-invitacion` con sesión activa; token inválido/ya usado → redirect a `/auth/confirm-error`.
- **`/aceptar-invitacion`, `/bienvenida`, `dashboard` modificado (capa de presentación):** sin prueba automatizada, mismo criterio que las páginas de los planes anteriores — verificación manual.
- **Verificación manual end-to-end (una sola task, como la Task 5 del plan anterior):** **no** puede reutilizar las dos invitaciones reales ya pendientes (`juanfe.gutierrez@gmail.com`, `juanfe.gutierrez+prueba@gmail.com`) — sus enlaces llevan un `redirect_to` fijado en el momento en que Supabase los generó, **antes** de que existiera `/auth/confirm`; hacer clic en ellos no prueba este flujo. Se usa una tercera dirección real y nueva (`juanfe.gutierrez+aceptar@gmail.com`) para disparar una invitación real con el `redirectTo` correcto. El usuario le da clic al enlace real de esa, pone contraseña, y confirma que llega a `/bienvenida` con el mensaje correcto. El resto (token inválido, rol mixto empleado+owner) se prueba con `generateLink` + navegador automatizado, sin gastar correos reales adicionales — las dos invitaciones viejas quedan pendientes para cuando exista un flujo de reenvío.

## 8. Próximo paso

Con este diseño aprobado, invocar la skill `writing-plans` para generar el plan de implementación detallado, tarea por tarea, siguiendo el mismo rigor (TDD, Global Constraints, auto-revisión) que los tres planes anteriores.
