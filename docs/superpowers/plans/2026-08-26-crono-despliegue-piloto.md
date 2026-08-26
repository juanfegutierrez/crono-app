# Crono — Despliegue del piloto Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **ESTE PLAN ES MIXTO.** Cada tarea está marcada con uno de dos tipos:
> - **[SUBAGENTE]** — código, se despacha normalmente con revisión por tarea.
> - **[MANOS DEL USUARIO]** — requiere las cuentas de Juan Felipe (crear proyectos, aceptar términos, escribir contraseñas). **NO se despacha a un subagente.** La sesión controladora guía paso a paso en español y espera confirmación del usuario, igual que las verificaciones manuales de los planes 6, 7 y 9.
>
> Las tareas de tipo MANOS son bloqueantes: las tareas de código que dependen de ellas no pueden empezar hasta que el usuario confirme que terminó.

**Goal:** Que las dos auxiliares del consultorio puedan usar Crono desde sus propios celulares, contra un backend en internet, sin que el computador de Juan Felipe intervenga.

**Architecture:** `apps/web` se despliega en Vercel contra un proyecto de Supabase de **producción** nuevo, separado del actual (que queda como desarrollo/pruebas). La app Android deja de tener la URL escrita a fuego y la recibe por `buildConfigField`, con un valor por tipo de build. Se genera un APK de release firmado que Juan Felipe instala a mano en cada celular. Sin Play Store, sin dominio propio, sin minificación.

**Tech Stack:** Vercel (plan gratuito), Supabase (segundo proyecto, plan gratuito), Supabase CLI para migraciones, Android Gradle Plugin 8.9.1 / Kotlin 2.4.0 / Ktor 3.5.1, `keytool` (viene con el JDK de Android Studio) para la llave de firma.

**Spec:** `docs/superpowers/specs/2026-08-26-crono-despliegue-piloto-design.md`

## Global Constraints

- **Sin Play Store, sin dominio propio, sin minificación (R8)** en este plan — ver spec §2.1, §2.3, §2.5. `isMinifyEnabled` se queda en `false` para `release`, con comentario que explique por qué.
- **Las pruebas automáticas siguen apuntando al proyecto de Supabase de DESARROLLO** (el actual, `ibpmvipsnvjttjbxfklm`). Ninguna prueba automatizada puede escribir en producción. `apps/web/.env.local` no cambia.
- **Ningún secreto entra al repositorio.** La llave de firma (`.jks`), su contraseña y `SUPABASE_SERVICE_ROLE_KEY` de producción viven fuera de git. La llave se referencia desde `local.properties`, que ya está en `.gitignore`.
- **La app en `debug` sigue apuntando a `http://10.0.2.2:3000`** para no romper el flujo de desarrollo contra el emulador.
- **`android:usesCleartextTraffic` no puede quedar en el manifiesto principal** — solo en el de `debug`, si hace falta.
- Todo el texto de UI en español, igual que el resto de la app.
- Las auxiliares siguen su registro manual en paralelo (spec §3): Crono no es el sistema oficial durante el piloto.

---

## Mapa de archivos

```
apps/android/app/build.gradle.kts              (Modificar: buildConfigField, signingConfigs, buildFeatures.buildConfig)
apps/android/app/src/main/AndroidManifest.xml  (Modificar: quitar usesCleartextTraffic)
apps/android/app/src/debug/AndroidManifest.xml (Crear: usesCleartextTraffic solo para debug)
apps/android/app/src/main/java/com/crono/app/data/CronoApiClient.kt        (Modificar: CRONO_BASE_URL desde BuildConfig; leerRespuesta dentro del try/catch)
apps/android/app/src/main/java/com/crono/app/ui/login/LoginViewModel.kt    (Modificar: BadRequestRestException)
apps/android/app/src/main/java/com/crono/app/ui/fichaje/FichajeViewModel.kt (Modificar: cargar() vuelve a Cargando; 401 de listarFichajes → NoAutorizado)
apps/android/app/src/test/java/com/crono/app/data/CronoApiClientTest.kt    (Modificar: pruebas de los arreglos)
apps/android/README.md                          (Modificar: cómo generar el APK de release)
docs/OPERACION.md                               (Crear)
```

---

### Task 1: Los cuatro hallazgos parqueados del plan 9 [SUBAGENTE]

Se hacen primero porque no dependen de ninguna infraestructura y dejan la app correcta antes de empezar a empaquetarla. Ver spec §4.4.

**Files:**
- Modify: `apps/android/app/src/main/java/com/crono/app/data/CronoApiClient.kt`
- Modify: `apps/android/app/src/main/java/com/crono/app/ui/login/LoginViewModel.kt`
- Modify: `apps/android/app/src/main/java/com/crono/app/ui/fichaje/FichajeViewModel.kt`
- Modify: `apps/android/app/src/main/java/com/crono/app/ui/fichaje/FichajeScreen.kt` (solo si hace falta para el hallazgo 4)
- Test: `apps/android/app/src/test/java/com/crono/app/data/CronoApiClientTest.kt`

**Interfaces:**
- Produces: `ApiResult.Fallo(mensaje, estado)` sin cambios de firma. `EstadoFichaje` sin subtipos nuevos.

- [ ] **Paso 1: Prueba que falla — cuerpo 200 no deserializable mata el proceso**

En `CronoApiClientTest.kt`, agregar:

```kotlin
    @Test
    fun `un 200 con cuerpo no deserializable devuelve Fallo en vez de lanzar`() = runTest {
        val cliente = clienteConRespuesta(
            HttpStatusCode.OK,
            "<html><body>Conectate a la red WiFi del centro comercial</body></html>"
        )
        val resultado = cliente.obtenerMe("token-falso")
        assertTrue(resultado is ApiResult.Fallo)
    }
```

- [ ] **Paso 2: Correr y verificar que falla**

Run: `./gradlew testDebugUnitTest --tests "com.crono.app.data.CronoApiClientTest"`
Expected: FALLA. La excepción de deserialización (`JsonConvertException` o `NoTransformationFoundException`) escapa de `obtenerMe` en vez de convertirse en `Fallo`, así que la prueba termina en error, no en aserción fallida.

- [ ] **Paso 3: Meter `leerRespuesta` dentro del try/catch**

En `CronoApiClient.kt`, la función `peticion` hoy deja `leerRespuesta(respuesta)` FUERA del `try`. Reescribirla así:

```kotlin
    private suspend inline fun <reified T> peticion(bloque: suspend () -> HttpResponse): ApiResult<T> {
        return try {
            leerRespuesta(bloque())
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            ApiResult.Fallo("No se pudo conectar. Revisa tu conexión e intenta de nuevo.")
        } catch (e: Exception) {
            // Un 2xx cuyo cuerpo no es el JSON esperado: el portal cautivo de un
            // WiFi público que responde HTML con estado 200 es el caso real. Antes
            // esto escapaba del viewModelScope.launch del caller y mataba el proceso.
            ApiResult.Fallo("Respuesta inesperada del servidor. Revisa tu conexión e intenta de nuevo.")
        }
    }
```

- [ ] **Paso 4: Correr y verificar que pasa**

Run: `./gradlew testDebugUnitTest --tests "com.crono.app.data.CronoApiClientTest"`
Expected: PASA, junto con las 9 pruebas que ya existían.

- [ ] **Paso 5: Arreglar la rama de error del login**

En `LoginViewModel.kt`, el `catch (e: AuthRestException)` solo se activa si GoTrue devolvió `error_code`. Si lo omite, supabase-kt lanza `BadRequestRestException` (paquete `io.github.jan.supabase.exceptions`, NO `AuthRestException`), que cae al `catch (e: Exception)` genérico y muestra "No se pudo conectar" ante una contraseña genuinamente equivocada.

Agregar el import:

```kotlin
import io.github.jan.supabase.exceptions.BadRequestRestException
```

Y agregar este `catch` **entre** el de `AuthRestException` y el de `Exception`:

```kotlin
            } catch (e: BadRequestRestException) {
                // supabase-kt lanza esto (no AuthRestException) cuando la respuesta de
                // GoTrue no trae error_code. Para el endpoint de sign-in, un 400 sin
                // código es un rechazo de credenciales — decir "no se pudo conectar"
                // ahí manda al empleado a revisar su señal cuando el problema era la
                // contraseña.
                _estado.value = EstadoLogin.Error("Correo o contraseña incorrectos")
```

- [ ] **Paso 6: `cargar()` vuelve a `Cargando` al reintentar**

En `FichajeViewModel.kt`, la función `cargar()` no reinicia el estado, así que al tocar "Reintentar" desde `ErrorCarga` no hay señal visual, y un fallo repetido con el mismo mensaje produce un `ErrorCarga` igual que `StateFlow` deduplica — el botón parece muerto.

Como primera línea dentro de `viewModelScope.launch { ... }` en `cargar()`, agregar:

```kotlin
            // Sin esto, "Reintentar" no da señal visual y un fallo repetido idéntico
            // es deduplicado por StateFlow: el botón se siente inerte.
            _estado.value = EstadoFichaje.Cargando
```

- [ ] **Paso 7: Un 401 de `listarFichajes` lleva al login**

En `FichajeViewModel.kt`, dentro de `cargarFichajeDeHoy`, la rama `is ApiResult.Fallo` manda todo a `ErrorCarga`. Un 401 ahí es expiración de sesión y debe ir a `NoAutorizado`, que sí ofrece el botón "Volver a ingresar". Reemplazar esa rama por:

```kotlin
            is ApiResult.Fallo -> {
                // Un 401 aquí es expiración de sesión, igual que en /api/me y /marcar:
                // debe llevar al login, no quedarse en una pantalla de reintento que
                // va a volver a fallar igual.
                _estado.value = if (entries.estado == 401) {
                    EstadoFichaje.NoAutorizado(entries.mensaje)
                } else {
                    EstadoFichaje.ErrorCarga(entries.mensaje)
                }
            }
```

- [ ] **Paso 8: Correr todas las pruebas**

Run: `./gradlew assembleDebug testDebugUnitTest`
Expected: `BUILD SUCCESSFUL`, 19 pruebas pasan (18 previas + la nueva).

- [ ] **Paso 9: Commit**

```bash
git add apps/android
git commit -m "fix(android): cierra los cuatro hallazgos parqueados antes de salir a internet"
```

---

### Task 2: Proyecto de Supabase de producción [MANOS DEL USUARIO]

**No despachar a un subagente.** Requiere la cuenta de Supabase de Juan Felipe y una contraseña de base de datos que solo él debe conocer.

La sesión controladora guía; el usuario ejecuta en el navegador. Ver spec §4.1 y §6.1.

- [ ] **Paso 1: Crear el proyecto (usuario)**

Instrucciones a dar, literales:

> 1. Entra a `https://supabase.com/dashboard` con tu cuenta.
> 2. Botón **New project**.
> 3. Nombre: `crono-produccion`.
> 4. **Database Password:** genera una y **guárdala en tu gestor de contraseñas ahora mismo**. Supabase no te la vuelve a mostrar, y la vamos a necesitar en el paso siguiente.
> 5. Región: **South America (São Paulo)** — es la más cercana a Colombia de las disponibles.
> 6. Plan: **Free**.
> 7. Dale crear y espera a que termine de aprovisionar (unos minutos).
> 8. Cuando esté listo, ve a **Project Settings → API** y cópiame dos cosas: la **Project URL** y la llave **anon public**. Esas dos son públicas, me las puedes pasar sin problema.
> 9. En esa misma pantalla está la llave **service_role**. **Esa NO me la pases por chat** — es la llave maestra que salta toda la seguridad. La vas a pegar directamente en Vercel en la Tarea 3.

- [ ] **Paso 2: Aplicar el esquema (controladora, con la contraseña que el usuario pegue)**

Pedirle al usuario que ejecute él mismo estos comandos (así la contraseña nunca pasa por el chat), desde `C:\Users\juanf\Projects\crono-app`:

```bash
npx supabase link --project-ref <REF_DEL_PROYECTO_NUEVO>
npx supabase db push
```

El `project-ref` es la parte del medio de la Project URL: en `https://abcdefgh.supabase.co`, el ref es `abcdefgh`.

`db push` aplica las 16 migraciones de `supabase/migrations/` en orden. Expected: termina sin error y lista las migraciones aplicadas.

- [ ] **Paso 3: Sembrar festivos y tasas legales (usuario)**

En el dashboard del proyecto nuevo, **SQL Editor**, pegar y ejecutar el contenido de estos dos archivos, uno a la vez:

- `supabase/seed/holidays_2026.sql`
- `supabase/seed/labor_rates_co.sql`

Verificar después, en el mismo SQL Editor:

```sql
select count(*) from holidays;
select count(*) from labor_rates;
```

Expected: ambos mayores que cero. Si `holidays` da 0, el fichaje va a liquidar los festivos como días normales.

- [ ] **Paso 4: Configurar el envío de correos (usuario)**

Sin esto, las invitaciones a las auxiliares no salen.

> En el proyecto nuevo: **Authentication → Emails → SMTP Settings**, activa **Enable Custom SMTP** y copia exactamente los mismos valores que ya tienes en el proyecto de desarrollo (ábrelo en otra pestaña y compáralos lado a lado). Son los de ZeptoMail.

- [ ] **Paso 5: Configurar la lista de Redirect URLs (usuario) — EL PASO QUE MÁS VECES HA FALLADO**

Ver spec §6.1. Esta lista arranca vacía en un proyecto nuevo, y Supabase **ignora en silencio** un `redirectTo` que no esté en ella: el enlace de invitación llega, el empleado le da clic, y aterriza en la página principal sin que nada indique el error.

Todavía no sabemos la URL de Vercel (sale en la Tarea 3), así que este paso se completa **al final de la Tarea 3**. Dejarlo anotado aquí y volver.

- [ ] **Paso 6: Confirmar antes de seguir**

El usuario confirma: proyecto creado, migraciones aplicadas, semillas cargadas con conteo mayor que cero, SMTP configurado. Anotar en el ledger la Project URL y el ref del proyecto nuevo.

---

### Task 3: Desplegar `apps/web` en Vercel [MANOS DEL USUARIO]

**No despachar a un subagente.** Requiere crear cuenta en Vercel, autorizar el acceso a GitHub y aceptar términos. Ver spec §4.2 y §6.3.

- [ ] **Paso 1: Crear cuenta e importar el repositorio (usuario)**

> 1. Entra a `https://vercel.com/signup` y regístrate **con tu cuenta de GitHub** (así queda conectado de una).
> 2. Elige el plan **Hobby** (gratuito).
> 3. En el panel, **Add New → Project**.
> 4. Busca el repositorio `crono-app` y dale **Import**. Si no aparece, Vercel te va a pedir permiso sobre tus repositorios — dáselo y vuelve a buscar.

- [ ] **Paso 2: Configurar el monorepo (usuario, con estos valores exactos)**

En la pantalla de configuración, antes de desplegar:

| Campo | Valor |
|---|---|
| Framework Preset | `Next.js` |
| Root Directory | `apps/web` |
| Include files outside root directory | **activado** (imprescindible: `apps/web` importa `@crono/domain` desde `packages/`) |
| Build Command | dejar el de por defecto |
| Install Command | dejar el de por defecto |

Si la opción de "Include files outside root directory" no aparece al elegir el Root Directory, buscarla en **Settings → General → Root Directory** después del primer intento.

- [ ] **Paso 3: Variables de entorno (usuario)**

En **Environment Variables**, agregar estas tres, todas para los tres entornos (Production, Preview, Development):

| Nombre | Valor |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | la Project URL del proyecto **de producción** (Tarea 2) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | la llave `anon public` del proyecto de producción |
| `SUPABASE_SERVICE_ROLE_KEY` | la llave `service_role` del proyecto de producción — **pégala directamente aquí, no la pases por chat** |

Estas tres son exactamente las que lee el código: `NEXT_PUBLIC_*` en `lib/supabase/client.ts`, `server.ts`, `mobile.ts` y `middleware.ts`; `SUPABASE_SERVICE_ROLE_KEY` solo en `lib/supabase/admin.ts` (invitaciones).

- [ ] **Paso 4: Desplegar y verificar (usuario + controladora)**

Dale **Deploy** y espera. Si falla, el error de construcción sale en pantalla — pásamelo y lo diagnosticamos.

Cuando termine, Vercel da una URL tipo `https://crono-app-xxxx.vercel.app`. Verificar en el navegador:

1. Abrir esa URL → debe cargar la página de Crono, no un error.
2. Abrir `<URL>/login` → debe verse el formulario de ingreso.

- [ ] **Paso 5: Completar el Paso 5 de la Tarea 2 (usuario)**

Ahora sí, en el proyecto de Supabase **de producción**: **Authentication → URL Configuration**.

| Campo | Valor |
|---|---|
| Site URL | la URL de Vercel, sin barra final |
| Redirect URLs | la URL de Vercel seguida de `/**` — por ejemplo `https://crono-app-xxxx.vercel.app/**` |

- [ ] **Paso 6: Confirmar antes de seguir**

El usuario confirma la URL de Vercel y que `/login` carga. **Anotar esa URL en el ledger: la Tarea 4 la necesita literal.**

---

### Task 4: La app apuntando a producción, sin tráfico sin cifrar, y firmada [SUBAGENTE]

Depende de la URL que produjo la Tarea 3, que le llega al implementador en el brief. Ver spec §4.3 y §2.5.

**Files:**
- Modify: `apps/android/app/build.gradle.kts`
- Modify: `apps/android/app/src/main/AndroidManifest.xml`
- Create: `apps/android/app/src/debug/AndroidManifest.xml`
- Modify: `apps/android/app/src/main/java/com/crono/app/data/CronoApiClient.kt`

**Interfaces:**
- Consumes: la URL HTTPS de producción (viene en el brief).
- Produces: `CRONO_BASE_URL` deja de ser una constante literal y pasa a leerse de `BuildConfig.CRONO_BASE_URL`. La firma de `CronoApiClient(baseUrl, client)` no cambia.

- [ ] **Paso 1: Activar `buildConfig` y declarar la URL por tipo de build**

En `apps/android/app/build.gradle.kts`, dentro de `android { ... }`:

Cambiar el bloque `buildFeatures`:

```kotlin
    buildFeatures {
        compose = true
        buildConfig = true
    }
```

Y reemplazar el bloque `buildTypes` completo por:

```kotlin
    buildTypes {
        debug {
            // 10.0.2.2 es el alias del emulador para el localhost de la máquina
            // anfitriona: solo funciona dentro del emulador, nunca en un celular real.
            buildConfigField("String", "CRONO_BASE_URL", "\"http://10.0.2.2:3000\"")
        }
        release {
            buildConfigField("String", "CRONO_BASE_URL", "\"<URL_DE_VERCEL>\"")
            // isMinifyEnabled se queda en false A PROPÓSITO — ver el diseño
            // 2026-08-26-crono-despliegue-piloto §2.5. R8 reescribe nombres de
            // clases y campos, y kotlinx.serialization / Ktor / supabase-kt dependen
            // de esos nombres para deserializar. Sin reglas de conservación exactas,
            // el resultado es una app que compila e instala pero falla SOLO en
            // release al leer datos. Se retoma al preparar Play Store, con tiempo
            // de probarlo.
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("release")
        }
    }
```

**`<URL_DE_VERCEL>` la entrega el brief de esta tarea, ya verificada.** Va sin barra final, por ejemplo `https://crono-app-xxxx.vercel.app`.

- [ ] **Paso 2: Configuración de firma que lee de `local.properties`**

En el mismo archivo, **antes** del bloque `android { ... }`, agregar la lectura:

```kotlin
import java.util.Properties

val propiedadesLocales = Properties().apply {
    val archivo = rootProject.file("local.properties")
    if (archivo.exists()) archivo.inputStream().use { load(it) }
}
```

Y dentro de `android { ... }`, **antes** de `buildTypes`, agregar:

```kotlin
    signingConfigs {
        create("release") {
            // Los cuatro valores viven en local.properties, que ya está en
            // .gitignore. La llave .jks NUNCA entra al repositorio: si se filtra,
            // cualquiera puede publicar actualizaciones falsas de esta app.
            val ruta = propiedadesLocales.getProperty("CRONO_KEYSTORE_FILE")
            if (ruta != null) {
                storeFile = file(ruta)
                storePassword = propiedadesLocales.getProperty("CRONO_KEYSTORE_PASSWORD")
                keyAlias = propiedadesLocales.getProperty("CRONO_KEY_ALIAS")
                keyPassword = propiedadesLocales.getProperty("CRONO_KEY_PASSWORD")
            }
        }
    }
```

El `if (ruta != null)` es deliberado: sin él, `assembleDebug` falla en cualquier máquina que no tenga la llave configurada, y eso rompería el trabajo de desarrollo y las pruebas.

- [ ] **Paso 3: `CronoApiClient` lee la URL de `BuildConfig`**

En `apps/android/app/src/main/java/com/crono/app/data/CronoApiClient.kt`, reemplazar la constante:

```kotlin
const val CRONO_BASE_URL = "http://10.0.2.2:3000"
```

por:

```kotlin
import com.crono.app.BuildConfig

// La URL del backend depende del tipo de build: el emulador habla con el
// computador de desarrollo, la app entregada habla con Vercel. Ver
// build.gradle.kts (buildConfigField).
val CRONO_BASE_URL: String = BuildConfig.CRONO_BASE_URL
```

(El import va con los demás imports, arriba del archivo; la declaración se queda donde estaba la constante.)

- [ ] **Paso 4: Quitar el tráfico sin cifrar del manifiesto principal**

En `apps/android/app/src/main/AndroidManifest.xml`, borrar esta línea del elemento `<application>`:

```xml
        android:usesCleartextTraffic="true">
```

y dejar que el atributo anterior (`android:theme="@style/Theme.Crono"`) cierre la etiqueta:

```xml
        android:theme="@style/Theme.Crono">
```

- [ ] **Paso 5: Devolverle el tráfico sin cifrar solo a `debug`**

Crear `apps/android/app/src/debug/AndroidManifest.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <!-- Solo para desarrollo: el backend local corre en http://10.0.2.2:3000,
         sin certificado. La app entregada habla HTTPS con Vercel y no necesita
         (ni debe tener) este permiso.
         No hace falta tools:replace: el manifiesto principal ya no declara este
         atributo (Paso 4), así que el merge lo agrega sin conflicto. -->
    <application android:usesCleartextTraffic="true" />

</manifest>
```

- [ ] **Paso 5b: Verificar que el manifiesto de release ya NO permite tráfico sin cifrar**

Run: `./gradlew processReleaseManifest` y luego revisar el manifiesto fusionado:

```bash
grep -c "usesCleartextTraffic" app/build/intermediates/merged_manifest/release/AndroidManifest.xml
```

Expected: `0`. Si sale `1`, el atributo se filtró al build de entrega y hay que corregirlo antes de seguir — es justo lo que este paso existe para atrapar.

Y el contrario, para confirmar que desarrollo sí lo conserva:

```bash
./gradlew processDebugManifest
grep -c "usesCleartextTraffic" app/build/intermediates/merged_manifest/debug/AndroidManifest.xml
```

Expected: `1`.

(Si la ruta exacta del manifiesto fusionado difiere en esta versión de AGP, buscarlo con `find app/build -name AndroidManifest.xml -path "*merged*"` y anotar la ruta real en el reporte.)

- [ ] **Paso 6: Verificar que el build de desarrollo sigue intacto**

Run: `./gradlew assembleDebug testDebugUnitTest`
Expected: `BUILD SUCCESSFUL`, 19 pruebas pasan. Este paso confirma que el `if (ruta != null)` de la firma no rompe a quien no tiene la llave.

- [ ] **Paso 7: Verificar que la URL quedó bien inyectada**

Run: `./gradlew assembleDebug` y luego revisar el archivo generado:

```bash
grep -r "CRONO_BASE_URL" app/build/generated/source/buildConfig/debug/
```

Expected: aparece `public static final String CRONO_BASE_URL = "http://10.0.2.2:3000";`

- [ ] **Paso 8: Commit**

```bash
git add apps/android
git commit -m "feat(android): URL por tipo de build, firma de release y sin cleartext en el manifiesto principal"
```

---

### Task 5: Generar la llave, compilar el APK firmado y probarlo en un celular real [MANOS DEL USUARIO]

**No despachar a un subagente.** La llave de firma y su contraseña no pueden pasar por un subagente ni quedar en un log. Ver spec §4.3, §6.4 y §6.5.

- [ ] **Paso 1: Generar la llave de firma (usuario ejecuta, la contraseña la elige él)**

Desde `C:\Users\juanf\Projects\crono-app\apps\android`, en PowerShell:

```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v `
  -keystore "$env:USERPROFILE\crono-release.jks" `
  -alias crono `
  -keyalg RSA -keysize 2048 -validity 10000
```

Va a preguntar una contraseña (dos veces) y unos datos de identidad (nombre, organización, ciudad, país — puede poner lo que quiera; para `country code` va `CO`).

> **Esto es lo más importante de toda la tarea:** guarda el archivo `crono-release.jks` y su contraseña en tu gestor de contraseñas, **y haz una copia en otro lado** (un disco externo, o cifrada en la nube). Android identifica una app por su firma. **Si pierdes esa llave, no puedes volver a publicar una actualización de esta app nunca** — habría que crear una app nueva con otro identificador y reinstalarla desde cero en cada celular.

- [ ] **Paso 2: Registrar la llave en `local.properties` (usuario)**

Agregar estas cuatro líneas a `apps/android/local.properties` (el archivo ya existe y ya está en `.gitignore`; **no** borrar la línea `sdk.dir` que ya tiene):

```
CRONO_KEYSTORE_FILE=C:\\Users\\juanf\\crono-release.jks
CRONO_KEYSTORE_PASSWORD=<la contraseña que elegiste>
CRONO_KEY_ALIAS=crono
CRONO_KEY_PASSWORD=<la misma contraseña>
```

Ojo con dos cosas: las barras invertidas van dobles, y el archivo debe quedar **sin BOM** (ver el README de `apps/android`, que ya documenta esta trampa de PowerShell).

- [ ] **Paso 3: Compilar el APK firmado**

```bash
cd apps/android
./gradlew assembleRelease
```

Expected: `BUILD SUCCESSFUL`, y el archivo queda en `app/build/outputs/apk/release/app-release.apk`.

Si falla con `keystore password was incorrect`, la contraseña de `local.properties` no coincide o el archivo tiene BOM.

- [ ] **Paso 4: Verificar que quedó firmado y apuntando a producción**

```bash
ANDROID_SDK="$(cygpath -m "$LOCALAPPDATA/Android/Sdk")"
BT=$(ls "$ANDROID_SDK/build-tools" | tail -1)
"$ANDROID_SDK/build-tools/$BT/apksigner.bat" verify --print-certs app/build/outputs/apk/release/app-release.apk
```

Expected: imprime el certificado con el alias `crono` — no un error de "no signature found".

Y confirmar que la URL de producción quedó dentro:

```bash
grep -r "CRONO_BASE_URL" app/build/generated/source/buildConfig/release/
```

Expected: la URL `https://...vercel.app`, **no** `10.0.2.2`.

- [ ] **Paso 5: Probar el APK en un celular REAL (no el emulador)**

Ver spec §6.4: que compile no es evidencia. El emulador tampoco sirve aquí, porque el objetivo es probar contra internet real desde un dispositivo real.

> 1. Pásale el archivo `app-release.apk` a tu celular (por cable, WhatsApp a ti mismo, o Google Drive).
> 2. Ábrelo desde el celular. Android te va a advertir sobre instalar apps de origen desconocido — dale permiso a la app desde la que lo estás abriendo.
> 3. Abre Crono e inicia sesión con la cuenta de empleado de prueba.
> 4. **Apaga el WiFi y déjalo solo con datos móviles.** Esto prueba que de verdad está hablando con internet y no con tu red local.
> 5. Marca una hora y verifica en la web de Vercel, desde el computador, que aparece.

- [ ] **Paso 6: Confirmar antes de seguir**

El usuario confirma que la app instalada en un celular real, con datos móviles, inició sesión y marcó correctamente.

---

### Task 6: Documento de operación y README actualizado [SUBAGENTE]

Ver spec §4.5.

**Files:**
- Create: `docs/OPERACION.md`
- Modify: `apps/android/README.md`

- [ ] **Paso 1: Escribir `docs/OPERACION.md`**

Contenido (rellenando `<URL_DE_VERCEL>` y `<REF_PRODUCCION>` con los valores reales, que vienen en el brief):

```markdown
# Operación de Crono

Lo que hay que saber para mantener Crono andando sin depender de recordar nada.

## Los dos mundos

| | Desarrollo | Producción |
|---|---|---|
| Supabase | ref `ibpmvipsnvjttjbxfklm` | ref `<REF_PRODUCCION>` |
| Web | `pnpm --filter @crono/web dev` en tu computador | `<URL_DE_VERCEL>` |
| Quién escribe ahí | las pruebas automáticas, tú | el consultorio real |

**Las pruebas automáticas SIEMPRE corren contra desarrollo.** `apps/web/.env.local`
apunta a desarrollo y no debe cambiar.

## Desplegar un cambio de la web

Subir a `master` en GitHub. Vercel despliega solo. Se ve el avance en
`https://vercel.com/dashboard`.

## Aplicar un cambio de base de datos

Toda migración nueva hay que aplicarla en LOS DOS proyectos:

```bash
npx supabase link --project-ref ibpmvipsnvjttjbxfklm
npx supabase db push
npx supabase link --project-ref <REF_PRODUCCION>
npx supabase db push
```

## Generar una versión nueva de la app Android

```bash
cd apps/android
./gradlew assembleRelease
```

Queda en `app/build/outputs/apk/release/app-release.apk`. Hay que instalarlo
a mano en cada celular (no hay actualizaciones automáticas sin Play Store).

Antes de generar una versión nueva, subir `versionCode` y `versionName` en
`apps/android/app/build.gradle.kts` — Android rechaza instalar encima una
app con `versionCode` igual o menor.

## Las llaves

| Qué | Dónde | Si se pierde |
|---|---|---|
| Llave de firma (`crono-release.jks`) | gestor de contraseñas + copia externa | **No se puede volver a actualizar la app.** Habría que publicar una app nueva y reinstalarla en cada celular. |
| `SUPABASE_SERVICE_ROLE_KEY` de producción | solo en las variables de Vercel | Se regenera desde el dashboard de Supabase |
| Contraseña de la base de datos de producción | gestor de contraseñas | Se restablece desde el dashboard de Supabase |

## Cuando algo falla, revisa en este orden

1. **Un enlace de invitación o de recuperación de contraseña no lleva a
   ningún lado, o cae en la página principal sin hacer nada:** es la lista
   de Redirect URLs de Supabase Auth (Authentication → URL Configuration).
   Esto ya causó dos ciclos completos de depuración en este proyecto.
2. **La app dice "No se pudo conectar":** revisa que `<URL_DE_VERCEL>` responda
   desde un navegador. Si responde, revisa el celular (¿tiene datos?).
3. **La web da error 500:** los registros están en Vercel, en la pestaña de
   Logs del despliegue.
4. **Un correo de invitación no llega:** revisa el SMTP en Supabase
   (Authentication → Emails → SMTP Settings) y la bandeja de spam.
```

- [ ] **Paso 2: Agregar la sección de release al README de Android**

En `apps/android/README.md`, reemplazar la sección `## Antes de un release real` (que hoy lista trabajo pendiente, ya hecho en este plan) por:

```markdown
## Generar el APK de entrega

Requiere la llave de firma configurada en `local.properties`
(`CRONO_KEYSTORE_FILE`, `CRONO_KEYSTORE_PASSWORD`, `CRONO_KEY_ALIAS`,
`CRONO_KEY_PASSWORD`). Ver `docs/OPERACION.md` para dónde vive esa llave.

```
./gradlew assembleRelease
```

El APK sale en `app/build/outputs/apk/release/app-release.apk` y apunta al
backend de producción. El build de `debug` sigue apuntando a
`http://10.0.2.2:3000` y solo funciona en el emulador.

**La minificación (R8) está desactivada a propósito** — ver el diseño
`docs/superpowers/specs/2026-08-26-crono-despliegue-piloto-design.md` §2.5.
No la actives sin escribir y probar las reglas de conservación para
kotlinx.serialization, Ktor y supabase-kt.
```

- [ ] **Paso 3: Commit**

```bash
git add docs/OPERACION.md apps/android/README.md
git commit -m "docs: guía de operación y cómo generar el APK de entrega"
```

---

### Task 7: Montar el consultorio real de punta a punta [MANOS DEL USUARIO]

**No despachar a un subagente.** Involucra personas reales y correos reales. Ver spec §4 y §6.2.

Esta es la primera vez que la cadena completa se recorre con alguien que no es Juan Felipe. Esperar fricción y tratarla como hallazgo, no como falla.

- [ ] **Paso 1: Crear la organización del consultorio**

En `<URL_DE_VERCEL>`, Juan Felipe se registra (cuenta nueva en la base de producción — la de desarrollo no existe aquí), crea la organización del consultorio, y configura salario mensual, días laborales por semana y descuento de almuerzo.

- [ ] **Paso 2: Invitar a la primera auxiliar**

Con su correo real. **Verificar que el correo llegue** antes de invitar a la segunda — si falla, el problema está en el SMTP o en la lista de Redirect URLs (Tarea 2, pasos 4 y 5).

- [ ] **Paso 3: La auxiliar acepta desde su propio celular**

Ella abre el enlace, define su contraseña, y debe aterrizar en la pantalla de bienvenida con los botones de fichar. Si aterriza en `/login` sin hacer nada, es la lista de Redirect URLs.

- [ ] **Paso 4: Instalarle la app**

Pasarle `app-release.apk`, instalarlo, iniciar sesión con las credenciales que ella acaba de definir, y que marque su ingreso.

- [ ] **Paso 5: Verificar desde el lado del dueño**

Juan Felipe, en `<URL_DE_VERCEL>`, debe ver esa marca con la hora correcta de Colombia.

- [ ] **Paso 6: Repetir con la segunda auxiliar**

- [ ] **Paso 7: Cerrar**

Anotar en el ledger cualquier fricción encontrada. Si aparece un defecto real, se arregla antes de dar por cerrado el plan, igual que en los planes 6, 7 y 9.
