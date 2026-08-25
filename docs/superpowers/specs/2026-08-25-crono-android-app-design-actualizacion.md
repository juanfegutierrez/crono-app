# Crono Android — Actualización del diseño

**Fecha:** 2026-08-25
**Estado:** Diseño aprobado en conversación, pendiente de revisión final del usuario antes de pasar a plan de implementación.
**Actualiza:** `docs/superpowers/specs/2026-08-20-crono-android-app-design.md` (el diseño original — sigue siendo la referencia para todo lo que este documento no menciona: arquitectura general, modelo de datos, estrategia de negocio, motor de recargos, estructura de carpetas, testing).

## 1. Por qué este documento

El diseño original tiene unos días. Desde entonces se construyó el resto del esqueleto caminante (fichaje, cierre de periodo, cuenta/política salarial — planes 6 y 7), y con eso salieron a la luz dos cosas que el diseño original no podía saber:

1. **Un hueco real de autenticación.** El diseño original decía que Android hablaría con la API de `apps/web` "autenticado con el JWT de la sesión". Pero `crearClienteServidor()` (`apps/web/lib/supabase/server.ts`) es 100% basado en cookies de navegador (`@supabase/ssr`) — no hay ningún camino hoy que acepte un token en el header `Authorization`. Una app Android nativa no maneja cookies de esa forma, así que ninguna ruta de la API le respondería.
2. **El fichaje ya funciona confiable desde la web** (`/bienvenida`, responsive). Esto no elimina la razón de ser de Android (aparecer en Play Store, notificaciones nativas, una experiencia más rápida en el bolsillo del empleado), pero sí significa que la primera etapa de Android ya no necesita volver a demostrar que el fichaje funciona — puede apoyarse en un backend que ya está construido, probado y en producción.

## 2. Alcance de esta actualización

**Dentro de alcance:**
- Cerrar el hueco de autenticación con un helper de backend nuevo, aislado del resto de la API.
- Documentar los contratos reales (no hipotéticos) de los 3 endpoints que Android va a consumir.
- Angostar el alcance de la "primera etapa" de Android en consecuencia.
- Decidir cómo recupera su contraseña un empleado que la olvidó, dentro de la app.

**Fuera de alcance (sin cambios respecto al diseño original):**
- Todo lo que no se menciona aquí: arquitectura Kotlin/Compose, cola local Room/DataStore, modelo de datos, motor de recargos (ya construido y verificado contra la Ley 2466, ver `packages/domain/src/labor-rates.ts`), estructura de carpetas, estrategia de negocio, testing. El diseño original sigue vigente para todo eso.
- El panel de administrador/dueño — sigue siendo solo web.
- Un flujo nativo de "olvidé mi contraseña" en Android (ver §5).

## 3. El hueco de autenticación y su solución

**Diagnóstico:** `crearClienteServidor()` lee las cookies de la petición vía `next/headers` y arma un cliente de Supabase con `createServerClient` de `@supabase/ssr`. Esto funciona para el navegador (que manda las cookies solo automáticamente en cada petición al mismo origen) pero no tiene ningún sentido para una app nativa — Android no tiene "cookies del navegador" que mandar.

**Solución:** un helper nuevo, `crearClienteMovil(token: string)`, que arma un cliente de Supabase con `createClient` de `@supabase/supabase-js` (no `createServerClient`, no cookies) pasando el JWT del header `Authorization` como el header de autenticación de cada petición a Supabase — así RLS ve el mismo `auth.uid()` que vería con la sesión de cookies, sin necesitar sesión de servidor en absoluto.

```typescript
// apps/web/lib/supabase/mobile.ts (nuevo — no toca lib/supabase/server.ts)
import { createClient } from '@supabase/supabase-js';

/**
 * Cliente de Supabase para las rutas que consume la app Android — nunca
 * cookies, siempre el JWT que Android ya obtuvo de supabase-kt al iniciar
 * sesión. RLS decide qué puede ver/escribir, igual que con el cliente de
 * cookies — nunca service_role.
 */
export function crearClienteMovil(token: string) {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    }
  );
}

/** Extrae el token del header Authorization: Bearer <token>, o null si no viene. */
export function tokenMovilDe(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length);
}
```

**Cómo lo usan las 3 rutas afectadas** (`/api/me`, `GET /api/time-entries`, `POST /api/time-entries/marcar`): cada una, al principio de su handler, revisa si viene un token móvil antes de caer al camino de cookies existente:

```typescript
const tokenMovil = tokenMovilDe(request);
const supabase = tokenMovil ? crearClienteMovil(tokenMovil) : await crearClienteServidor();
const {
  data: { user },
  error: authError,
} = tokenMovil ? await supabase.auth.getUser(tokenMovil) : await supabase.auth.getUser();
```

(`auth.getUser(token)` con el token explícito valida el JWT contra el servidor de Supabase Auth directamente — no depende de sesión guardada en el cliente, correcto para un cliente con `persistSession: false`.)

**Por qué no tocar `crearClienteServidor()` directamente:** esa función la usan hoy más de 15 rutas ya construidas, probadas y revisadas en 3 planes distintos. Un helper nuevo y separado significa que ninguna de esas rutas cambia una sola línea — cero riesgo de romper algo que ya funciona, a cambio de 3 líneas repetidas en 3 archivos.

## 4. Los 3 endpoints que consume Android

Ya existen, ya están construidos y probados — Android los consume tal cual, con la única adición del header `Authorization`.

```
1. Login (no pasa por apps/web — Android habla directo con Supabase):
     supabase.auth.signInWithPassword(email, password)  [supabase-kt]
     → access_token (JWT), que se guarda y se manda en cada llamada siguiente

2. GET /api/me
     Header: Authorization: Bearer <access_token>
     → { userId, email, memberships: [{ org_id, rol, organizations: { nombre } }] }
     Android usa esto tras el login para saber en qué organización está.
     Si el rol no es "empleado" (es owner/admin), la app muestra un mensaje
     indicando que esa cuenta debe usar la web — el panel de administrador
     no existe en Android (ver diseño original §5, "por qué app para
     empleado y web para empleador").

3. GET /api/time-entries?orgId=...&mes=...&anio=...
     Header: Authorization: Bearer <access_token>
     → { entries: [{ id, fecha, ingreso, salida_almuerzo, regreso_almuerzo,
         salida, ... }] }
     Android filtra la fila de la fecha de hoy (Colombia) para saber qué
     botón habilitar — misma lógica de estado que ya usa /bienvenida en la
     web (ver apps/web/app/bienvenida/page.tsx).

4. POST /api/time-entries/marcar
     Header: Authorization: Bearer <access_token>
     Body: { orgId, tipo: 'ingreso' | 'salida_almuerzo' | 'regreso_almuerzo' | 'salida' }
     → la fila del día actualizada (mismas columnas que el entry de arriba)
     La hora la pone el servidor siempre — Android nunca manda una hora, ni
     siquiera para reintentar un envío que falló por señal (la cola local
     de la sección "Única adición" del diseño original reintenta la MISMA
     petición, no reconstruye la hora del lado del cliente).
```

Ningún endpoint nuevo hace falta para la primera etapa — el trabajo de backend de este plan se reduce a `crearClienteMovil`/`tokenMovilDe` y las 3 líneas de cada ruta existente que las usan.

## 5. Recuperar contraseña desde Android

La app Android no construye su propio flujo de "olvidé mi contraseña". Si el empleado lo necesita, la app muestra un mensaje ("Recupera tu contraseña desde [sitio web]") con el enlace a `/olvide-contrasena` de la web (construido en el plan de cuenta-y-política-salarial) — el mismo usuario de Supabase, la misma contraseña, sin duplicar el mecanismo de fragmento de URL/PKCE en una app nativa (que necesitaría su propio manejo de deep links, un flujo aparte, para un caso de uso poco frecuente).

## 6. Alcance de la primera etapa (revisado)

El diseño original (§6) definía el "esqueleto caminante" de Android como parte de probar que el fichaje funcionaba de punta a punta — eso ya está probado desde la web. La primera etapa de Android se reduce entonces a:

1. Iniciar sesión (supabase-kt).
2. Consultar `/api/me`, confirmar rol de empleado, guardar `org_id`.
3. Consultar `/api/time-entries` del mes actual, mostrar la jornada de hoy y el acumulado del mes.
4. Los 4 botones de marcar, con la misma lógica de habilitado/deshabilitado que la web.
5. Cola local para reintentar un `POST /marcar` que falló por señal.

Sin checkpoints, sin resumen de periodos cerrados, sin ninguna vista de administrador — todo eso, si algún día hace falta en el celular, es una vista de solo lectura agregada más adelante (ya contemplado así en el diseño original §5).

## 7. Próximo paso

Con este diseño aprobado, el siguiente paso es invocar la skill `writing-plans` para generar el plan de implementación detallado, empezando por `crearClienteMovil`/`tokenMovilDe` y las 3 rutas afectadas (backend), y siguiendo con el proyecto Gradle/Kotlin (`apps/android`, fuera del workspace de pnpm, como ya define el diseño original §5).
