# Crono — Despliegue del piloto (backend en internet + app instalable)

**Fecha:** 2026-08-26
**Estado:** Diseño aprobado en conversación, pendiente de revisión final del usuario antes de pasar a plan de implementación.
**Origen:** Juan Felipe probó la app Android por primera vez (plan 9, `docs/superpowers/plans/2026-08-25-apps-android-empleado.md`) y planteó tres necesidades nuevas: geolocalización de las marcas, un perfil mensual para el empleado, y publicar la app. **Este documento cubre solo la tercera, reformulada.** Ver §8 para las otras dos.

---

## 1. El problema que resuelve

Hoy la app Android solo funciona si el computador de Juan Felipe está encendido con el servidor de desarrollo corriendo, porque apunta a `http://10.0.2.2:3000` — el alias que usa el emulador para llegar al `localhost` de la máquina anfitriona. Eso significa que **nadie más puede usar Crono**, ni siquiera en el mismo edificio.

El primer cliente real es el consultorio de la esposa de Juan Felipe, donde dos auxiliares llevan hoy su horario a mano. Para que ellas puedan probar la app desde sus propios celulares hace falta: la parte web/API corriendo en un servidor de internet, y un archivo de app instalable que apunte ahí.

Ese es todo el alcance de este proyecto.

## 2. Decisiones tomadas y por qué

### 2.1 Instalación directa, no Play Store (todavía)

Para un piloto de dos personas, Play Store es ceremonia: cuenta de desarrollador (25 USD), política de privacidad publicada, formulario de datos, ícono y capturas, y una revisión de Google que puede tardar días y rechazar por detalles. Nada de eso acerca el objetivo de que dos auxiliares fichen mañana.

Se entrega un archivo APK que Juan Felipe instala físicamente en cada celular.

**Costo aceptado:** cada actualización futura hay que instalarla a mano, celular por celular. Con dos personas es manejable; es también la razón principal por la que Play Store se vuelve necesario apenas haya un segundo cliente.

### 2.2 Vercel, plan gratuito

`apps/web` se despliega en Vercel (la empresa detrás de Next.js): se conecta al repositorio de GitHub y redespliega solo con cada cambio en `master`. Cero mantenimiento de servidor.

**Limitación conocida y aceptada:** los términos del plan gratuito son para uso no comercial. Mientras el piloto no facture, cumple. El día que haya un cliente pagando, hay que pasar al plan de pago (~20 USD/mes) — no es un cambio técnico, es un cambio de plan.

Se descartó usar el VPS existente (donde corre Fénix): no tiene el límite comercial, pero exige configurar servidor, certificado TLS y proceso de actualización a mano, y deja a Juan Felipe a cargo del tiempo de actividad. Para un piloto, es cambiar un límite contractual futuro por trabajo de operación presente.

### 2.3 Dominio propio: no

La marca definitiva sigue sin decidirse ("Crono" es nombre de trabajo, ver diseño original §8.3). Comprar un dominio de un nombre que puede cambiar es gasto prematuro. La dirección que asigna Vercel (`crono-app.vercel.app` o similar) sirve igual para un piloto.

### 2.4 Dos proyectos de Supabase separados

Hoy hay uno solo, y ahí conviven los datos de prueba y las pruebas automáticas — que **crean y borran usuarios reales** en cada corrida. Si el consultorio trabajara sobre esa misma base, un error en el código de limpieza podría borrar horas trabajadas reales. No es hipotético: este proyecto ya tuvo un helper de limpieza que se tragaba errores en silencio y dejaba datos huérfanos (ver `feedback_workflow` en la memoria del proyecto).

Queda:

| | Desarrollo (el actual, `ibpmvipsnvjttjbxfklm`) | Producción (nuevo) |
|---|---|---|
| Contenido | Datos de prueba, cuentas `+aceptar` | El consultorio real y sus auxiliares |
| Quién escribe | Pruebas automáticas, desarrollo local | Solo la web y la app desplegadas |
| Si se corrompe | No pasa nada | Se pierden horas reales |

Supabase permite dos proyectos en el plan gratuito, así que no cuesta dinero.

**Costo aceptado:** a partir de aquí, todo cambio de esquema hay que aplicarlo en los dos proyectos. Es la disciplina correcta, pero es nueva.

### 2.5 Sin minificación (R8) en la versión de entrega

El instinto sería activar minificación para el build de release. **No se hace en este proyecto.** R8 reescribe nombres de clases y campos, y tanto `kotlinx.serialization` como Ktor y supabase-kt dependen de esos nombres para deserializar las respuestas del servidor. Sin reglas de conservación exactas, el resultado es una app que compila, instala, y falla solo en release al leer datos — la clase de error más cara de diagnosticar, y de la familia que ya mordió a este proyecto (ver el bug de `Instant.parse` en el plan 9: invisible en desarrollo, real en producción).

Para dos auxiliares, unos megabytes de más en el APK no le importan a nadie. La minificación se retoma cuando se prepare Play Store, con tiempo de probarla.

`isMinifyEnabled` se deja explícitamente en `false` para `release`, con un comentario que explique por qué, para que nadie lo "arregle" sin leer esto.

## 3. Supuesto que define el nivel de exigencia

**Las auxiliares siguen llevando su registro actual en paralelo.** Crono no es el sistema de registro oficial durante el piloto — corre al lado del que ya usan.

Consecuencias de diseño, ambas deliberadas:
- **No se importa historial.** No hace falta migrar los horarios que ya tienen.
- **No se blinda la confiabilidad al extremo.** Si Crono falla un día, se pierde una prueba, no una nómina. Eso justifica salir con instalación directa, sin minificar, y sin redundancia.

Este supuesto es de Juan Felipe, no una suposición del diseño. Si cambia — si en algún momento las auxiliares dejan el registro manual y dependen solo de Crono — hay que revisar esta sección antes de seguir agregando cosas encima.

## 4. Qué se construye

### 4.1 Proyecto de Supabase de producción

- Aplicar las migraciones ya versionadas de `supabase/migrations/` (esquema + RLS).
- Sembrar los festivos de Colombia desde `supabase/seed/`.
- Configurar el SMTP de ZeptoMail para los correos de invitación. Las credenciales son las mismas que ya usa el proyecto de desarrollo: se leen de su configuración en la consola de Supabase (Authentication → SMTP Settings), no están en el repositorio.
- **Configurar la lista de Redirect URLs desde el principio**, con la dirección real de Vercel. Ver §6.1 — esta es la pieza que más veces ha fallado en este proyecto.

### 4.2 Despliegue de `apps/web` en Vercel

- Conectar el repositorio de GitHub.
- Configurar el monorepo: `apps/web` como directorio raíz del proyecto, con `pnpm` y la resolución del paquete `@crono/domain` del workspace.
- Variables de entorno apuntando al **proyecto de Supabase de producción**.
- Verificar que el despliegue responde y que el flujo de registro/login funciona contra la base nueva.

### 4.3 La app Android apuntando a producción

- `CRONO_BASE_URL` deja de estar escrito a fuego en `CronoApiClient.kt` y pasa a `buildConfigField`, con dos valores: `http://10.0.2.2:3000` en `debug`, la URL HTTPS de Vercel en `release`.
- Quitar `android:usesCleartextTraffic="true"` del manifiesto principal. Si el build de debug lo necesita para seguir hablando con el computador, va en `src/debug/AndroidManifest.xml`, nunca en el principal.
- Configuración de firma para `release`. **La llave de firma y su contraseña no se versionan** — van en un lugar seguro fuera del repositorio, y el `build.gradle.kts` las lee de `local.properties` (que ya está en `.gitignore` y ya se usa para `sdk.dir`). Documentar dónde quedó guardada, y que **perderla impide publicar cualquier actualización futura de esta app** (Android identifica una app por su firma; sin la llave original habría que publicar una app nueva y reinstalar desde cero).
- `isMinifyEnabled = false` explícito con su comentario (§2.5).

### 4.4 Los cuatro hallazgos parqueados del plan 9

Se arreglan aquí, no después. Estaban parqueados con el criterio correcto para una app que solo hablaba con `localhost`; **salir a internet real cambia ese criterio**, sobre todo el primero:

1. **`leerRespuesta` fuera del try/catch** (`CronoApiClient.kt`): una respuesta 200 con cuerpo que no se puede deserializar — el caso típico del portal cautivo de un wifi público que devuelve HTML — todavía mata el proceso. En una sala de espera con wifi de cortesía esto deja de ser hipotético. Ampliar el catch para cubrir también la deserialización.
2. **La rama de error del login se invierte si GoTrue omite `error_code`**: una contraseña equivocada se reporta como "No se pudo conectar". Manejar el caso.
3. **`cargar()` no vuelve a `Cargando` al reintentar**: el botón "Reintentar" parece inerte porque `StateFlow` deduplica un `ErrorCarga` idéntico.
4. **Un 401 de `listarFichajes` cae en `ErrorCarga`, no en `NoAutorizado`**: el usuario necesita un toque extra para volver al login, y la afirmación del README sobre el 401 solo es cierta para los otros dos endpoints.

### 4.5 Documentación de operación

Un documento corto (`docs/OPERACION.md`) con lo que Juan Felipe necesita para no depender de recordar nada: cómo desplegar, dónde están las llaves, cómo generar un APK nuevo, cómo aplicar una migración en los dos proyectos de Supabase, y qué revisar primero cuando algo falle.

## 5. Cómo se prueba

- **Pruebas automáticas:** siguen corriendo contra el proyecto de Supabase de **desarrollo**, exactamente como hoy. No cambian de destino, y nunca tocan producción.
- **Los cuatro arreglos de §4.4** llevan pruebas unitarias reales, como el resto de la app (el caso del cuerpo no deserializable es directamente testeable con un `MockEngine` que devuelva HTML con estado 200).
- **Producción se verifica a mano, una vez**, con el recorrido completo de §6.2. No hay pruebas automáticas contra producción, a propósito: escribirían datos en la base del consultorio.

## 6. Riesgos, en orden de probabilidad

### 6.1 El correo de invitación en el proyecto nuevo

La pieza que más veces ha fallado en este proyecto: **dos ciclos completos de depuración**, las dos por la lista de Redirect URLs de Supabase Auth, que ignora en silencio un `redirectTo` no autorizado y cae de vuelta al Site URL sin dar error. Un proyecto nuevo empieza con esa lista vacía, así que fallará si no se configura de entrada.

**Mitigación:** configurar y verificar la lista como paso explícito y comprobado del plan, antes de intentar la primera invitación real. La consola de Supabase y la Management API sirven para verificarlo (`GET /v1/projects/{ref}/config/auth`).

### 6.2 El recorrido completo nunca se ha hecho con personas reales

Cada pieza está probada por separado, pero **la cadena entera — crear la organización, configurar la política salarial, invitar por correo real, que otra persona acepte en su propio celular, defina su contraseña y fiche — nunca se ha ejecutado de corrido con alguien que no sea Juan Felipe**. La primera auxiliar real será la primera vez de verdad.

**Mitigación:** hacer ese recorrido como paso final del plan, con Juan Felipe presente, y tratar la fricción que aparezca como hallazgo esperado, no como falla del plan.

### 6.3 Desplegar un monorepo pnpm en Vercel

`apps/web` depende de `@crono/domain` vía workspace. Vercel necesita configuración explícita de directorio raíz y comando de construcción. Es conocido, pero hay que acertarle.

### 6.4 El build de release no es idéntico al de debug

Aun sin minificación, el build firmado difiere (recursos, empaquetado). **Hay que instalar el APK de release en un celular real y recorrerlo antes de entregárselo a nadie** — que compile no es evidencia. Esto es la lección del plan 9 (`Instant.parse` funcionaba en el emulador API 36 y habría fallado en Android 8–13) aplicada al empaquetado.

### 6.5 Pérdida de la llave de firma

Sin la llave original no se puede actualizar la app nunca más. Documentar dónde queda y hacer una copia de respaldo es parte del entregable, no un extra.

## 7. Explícitamente fuera de alcance

- Play Store, política de privacidad publicada, formulario de datos de Google.
- Dominio propio.
- Minificación / R8.
- Importar el historial de horarios que las auxiliares llevan hoy.
- Actualizaciones automáticas de la app.
- Cualquier redundancia, respaldo automatizado o monitoreo más allá de lo que Supabase y Vercel dan por defecto.

## 8. Los otros dos proyectos que Juan Felipe planteó

Quedaron fuera de este documento a propósito, y cada uno necesita su propio diseño:

**Perfil mensual del empleado.** Una pantalla en la app donde la auxiliar vea su mes: horas de entrada y salida por día, y el acumulado. Reemplaza el registro manual que llevan hoy. Es el más pequeño de los tres y reutiliza `GET /api/time-entries`, que ya existe y ya está probado. Se puede diseñar apenas este proyecto termine.

**Geolocalización de las marcas.** Amarrar cada fichaje a la ubicación del celular, para que un empleado no pueda marcar entrada sin haber llegado. Dos cosas que hay que decidir antes de diseñarlo, y que se le advirtieron a Juan Felipe:

1. **El GPS se puede falsear.** Existen apps de ubicación simulada; sí se puede detectar que el modo está activo, lo que sube bastante la barrera, pero la conclusión honesta es que la geolocalización es **un disuasivo fuerte, no una prueba**.
2. **Cambia la naturaleza legal del producto.** La ubicación de una persona es dato personal sensible bajo la Ley 1581 de 2012 (habeas data): exige consentimiento explícito e informado, propósito declarado, límite de retención, y no reutilizarla para otra cosa. También obliga a política de privacidad publicada — que Play Store exige de todas formas para una app que pide ubicación.

Bien hecho es un diferenciador vendible ("se registra la ubicación solo en el instante de marcar, nunca se rastrea durante el día"); mal hecho es un pasivo legal. Merece su propia sesión de diseño.

## 9. Próximo paso

Con este diseño aprobado, el siguiente paso es invocar la skill `writing-plans` para generar el plan de implementación detallado.
