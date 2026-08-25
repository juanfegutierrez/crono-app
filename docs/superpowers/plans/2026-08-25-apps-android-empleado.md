# Crono Android — App del empleado Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Excepción:** la Tarea 5 de este plan no se despacha a un subagente — es una verificación manual interactiva con el usuario (ver esa tarea para el porqué).

**Goal:** Una app nativa Android (Kotlin + Jetpack Compose) para que un empleado inicie sesión, vea el estado de su jornada de hoy y marque ingreso/salida a almuerzo/regreso/salida — hablando con la API de `apps/web` ya construida y con autenticación Bearer ya lista (plan `apps-web-autenticacion-movil`).

**Architecture:** `supabase-kt` se usa solo para iniciar sesión contra Supabase Auth directamente (nunca contra la API de `apps/web`). El token de acceso resultante se guarda en DataStore y se manda como header `Authorization: Bearer` en cada llamada a los 3 endpoints ya construidos (`/api/me`, `/api/time-entries`, `/api/time-entries/marcar`) usando un cliente Ktor propio de la app. Android nunca calcula nada — pinta lo que la API ya decidió, igual que la web.

**Tech Stack:** Kotlin 2.1.0, Jetpack Compose (BOM 2025.01.01), Gradle 8.11.1 + Android Gradle Plugin 8.9.0, `supabase-kt` 3.7.0 (módulo `auth-kt`), Ktor Client 3.0.3 (motor OkHttp) + `kotlinx.serialization` para el cliente de la API propia, DataStore Preferences para guardar el token, Navigation Compose.

**Spec:** `docs/superpowers/specs/2026-08-25-crono-android-app-design-actualizacion.md` (actualiza `docs/superpowers/specs/2026-08-20-crono-android-app-design.md` — ambos son la autoridad de diseño).

## Global Constraints

- `minSdk` 26 (mínimo de `supabase-kt`), `compileSdk` 36, `targetSdk` 36 — coinciden con las plataformas ya instaladas localmente (confirmado antes de escribir este plan).
- `applicationId` / namespace: `com.crono.app`.
- Android nunca calcula nada de nómina ni decide reglas de negocio — solo pinta lo que la API ya liquidó/decidió. Ver diseño original §5.
- Cero SDKs de terceros de analítica o publicidad (ver diseño original §4, "Seriedad como propiedad técnica").
- Todo el texto de UI en español, igual que `apps/web` (sin librería de i18n — texto directo en los Composables, mismo patrón que la web).
- El panel de administrador no existe en Android: si `/api/me` no devuelve una membresía con `rol == "empleado"`, la app muestra un mensaje y nunca llega a la pantalla de fichaje (ver diseño actualizado §4, punto 2).
- **Sin cola local (offline) en este plan** — decisión explícita del usuario al aprobar el alcance: un `POST /marcar` que falla muestra el error y el empleado reintenta a mano, igual que la web. Queda para un plan aparte.
- **Sin recuperación de contraseña nativa** — la app remite a la web (ver diseño actualizado §5). No hay manejo de deep links en este plan.
- La hora de cada marca la pone siempre el servidor — la app nunca envía una hora en el body de `/marcar`.
- **Sin renovación de sesión** en este plan: el token se guarda una vez al iniciar sesión y no se refresca; cuando expire, la próxima llamada devuelve 401 y el empleado debe volver a iniciar sesión. Documentado como limitación conocida en el README de la app, no un defecto a esconder.
- **Sin pruebas de UI de Compose instrumentadas** en este plan — la lógica de decisión (parseo de la API, habilitar/deshabilitar botones) se prueba con pruebas unitarias JVM reales; las pruebas de interacción en el emulador quedan para cuando haya más pantallas que justifiquen mantenerlas. La verificación real end-to-end de la UI ocurre en la Tarea 5, manual, sobre el emulador real.
- **Cuidado con el rate limit de Supabase Auth:** cualquier llamada real a `signInWithPassword`/`signInWith(Email)` cuenta contra el límite de 30 intentos/5min/IP que ya ha mordido este proyecto varias veces. Nunca escribir un test automatizado que inicie sesión real en un loop; cada tarea de este plan hace como máximo una llamada real de login (o ninguna, usando mocks/engines falsos).

---

## Mapa de archivos

```
apps/android/                                          (proyecto Gradle independiente, fuera del workspace de pnpm)
├── settings.gradle.kts
├── build.gradle.kts
├── gradle.properties
├── .gitignore
├── gradle/wrapper/gradle-wrapper.properties            (generado al bootstrapear el wrapper, Tarea 1)
├── local.properties                                    (gitignored — sdk.dir de la máquina, nunca committeado)
├── README.md                                            (Tarea 4)
└── app/
    ├── build.gradle.kts
    ├── proguard-rules.pro
    └── src/
        ├── main/
        │   ├── AndroidManifest.xml
        │   ├── java/com/crono/app/
        │   │   ├── MainActivity.kt                     (placeholder en Tarea 1, reescrito en Tarea 4)
        │   │   ├── data/
        │   │   │   ├── SupabaseClientProvider.kt        (Tarea 2)
        │   │   │   ├── SesionStore.kt                   (Tarea 2)
        │   │   │   ├── ApiModels.kt                     (Tarea 3)
        │   │   │   ├── CronoApiClient.kt                (Tarea 3)
        │   │   │   └── FechaColombia.kt                 (Tarea 4)
        │   │   └── ui/
        │   │       ├── theme/Color.kt, Theme.kt         (Tarea 1)
        │   │       ├── login/LoginViewModel.kt           (Tarea 2)
        │   │       ├── login/LoginScreen.kt              (Tarea 2)
        │   │       ├── fichaje/FichajeViewModel.kt        (Tarea 4)
        │   │       └── fichaje/FichajeScreen.kt           (Tarea 4)
        │   └── res/
        │       ├── values/strings.xml, themes.xml, colors.xml
        │       ├── drawable/ic_launcher_foreground.xml
        │       └── mipmap-anydpi-v26/ic_launcher.xml, ic_launcher_round.xml
        └── test/java/com/crono/app/
            ├── ui/login/LoginViewModelTest.kt            (Tarea 2)
            └── data/CronoApiClientTest.kt                (Tarea 3)
```

---

### Tarea 1: Andamiaje del proyecto Gradle/Kotlin/Compose y verificación real de build

Esta tarea existe para absorber TODO el riesgo de versiones (Gradle/AGP/Kotlin/Compose/supabase-kt/Ktor) en un solo lugar, antes de escribir ninguna pantalla. Declara de una vez todas las dependencias que el resto del plan va a usar — así un problema de resolución de dependencias aparece aquí, no a mitad de la Tarea 3.

**Files:**
- Create: `apps/android/settings.gradle.kts`
- Create: `apps/android/build.gradle.kts`
- Create: `apps/android/gradle.properties`
- Create: `apps/android/.gitignore`
- Create: `apps/android/app/build.gradle.kts`
- Create: `apps/android/app/proguard-rules.pro`
- Create: `apps/android/app/src/main/AndroidManifest.xml`
- Create: `apps/android/app/src/main/java/com/crono/app/MainActivity.kt`
- Create: `apps/android/app/src/main/java/com/crono/app/ui/theme/Color.kt`
- Create: `apps/android/app/src/main/java/com/crono/app/ui/theme/Theme.kt`
- Create: `apps/android/app/src/main/res/values/strings.xml`
- Create: `apps/android/app/src/main/res/values/themes.xml`
- Create: `apps/android/app/src/main/res/values/colors.xml`
- Create: `apps/android/app/src/main/res/drawable/ic_launcher_foreground.xml`
- Create: `apps/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml`
- Create: `apps/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml`

**Interfaces:**
- Produces: el módulo Gradle `:app` con `applicationId = "com.crono.app"`, listo para que las tareas siguientes agreguen archivos Kotlin sin tocar `build.gradle.kts` de nuevo. Produces: `CronoTheme` (composable, en `com.crono.app.ui.theme`) que las tareas 2 y 4 envuelven alrededor de sus pantallas.

- [ ] **Paso 1: Crear los archivos de configuración de Gradle**

`apps/android/settings.gradle.kts`:
```kotlin
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "crono-android"
include(":app")
```

`apps/android/build.gradle.kts`:
```kotlin
plugins {
    id("com.android.application") version "8.9.0" apply false
    id("org.jetbrains.kotlin.android") version "2.1.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.0" apply false
    id("org.jetbrains.kotlin.plugin.serialization") version "2.1.0" apply false
}
```

`apps/android/gradle.properties`:
```
org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
```

`apps/android/.gitignore`:
```
*.iml
.gradle/
/local.properties
/.idea/
.DS_Store
/build/
/captures/
.externalNativeBuild/
.cxx/
app/build/
```

- [ ] **Paso 2: Crear el módulo `:app` — manifiesto, recursos mínimos, icono**

`apps/android/app/src/main/AndroidManifest.xml`:
```xml
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />

    <application
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:label="@string/app_name"
        android:theme="@style/Theme.Crono"
        android:usesCleartextTraffic="true">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:theme="@style/Theme.Crono">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>

</manifest>
```

`usesCleartextTraffic="true"` es necesario para las pruebas locales contra `http://10.0.2.2:3000` (el emulador no tiene HTTPS en el backend de desarrollo). Cuando la app apunte a un backend real desplegado (HTTPS), esta bandera deja de importar — Android nunca bloquea tráfico HTTPS.

`apps/android/app/src/main/res/values/strings.xml`:
```xml
<resources>
    <string name="app_name">Crono</string>
</resources>
```

`apps/android/app/src/main/res/values/themes.xml`:
```xml
<resources>
    <style name="Theme.Crono" parent="android:Theme.Material.Light.NoActionBar" />
</resources>
```

`apps/android/app/src/main/res/values/colors.xml`:
```xml
<resources>
    <color name="ic_launcher_background">#1B4965</color>
</resources>
```

`apps/android/app/src/main/res/drawable/ic_launcher_foreground.xml`:
```xml
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M54,24 A30,30 0 1 0 54,84 A30,30 0 1 0 54,24 Z M54,30 A24,24 0 1 1 54,78 A24,24 0 1 1 54,30 Z" />
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M52,38 L56,38 L56,56 L70,56 L70,60 L52,60 Z" />
</vector>
```

`apps/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml` y `ic_launcher_round.xml` (mismo contenido en los dos archivos):
```xml
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
```

`apps/android/app/proguard-rules.pro`:
```
# Sin reglas específicas todavía — minifyEnabled queda en false hasta que
# este proyecto tenga un build de release real.
```

- [ ] **Paso 3: `app/build.gradle.kts` con todas las dependencias del plan completo**

```kotlin
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

android {
    namespace = "com.crono.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.crono.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.01.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.navigation:navigation-compose:2.8.5")
    implementation("androidx.datastore:datastore-preferences:1.1.1")

    implementation(platform("io.github.jan-tennert.supabase:bom:3.7.0"))
    implementation("io.github.jan-tennert.supabase:auth-kt")

    implementation("io.ktor:ktor-client-core:3.0.3")
    implementation("io.ktor:ktor-client-okhttp:3.0.3")
    implementation("io.ktor:ktor-client-content-negotiation:3.0.3")
    implementation("io.ktor:ktor-serialization-kotlinx-json:3.0.3")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("io.ktor:ktor-client-mock:3.0.3")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")

    debugImplementation("androidx.compose.ui:ui-tooling")
}
```

- [ ] **Paso 4: Tema mínimo de Compose**

`apps/android/app/src/main/java/com/crono/app/ui/theme/Color.kt`:
```kotlin
package com.crono.app.ui.theme

import androidx.compose.ui.graphics.Color

val AzulCrono = Color(0xFF1B4965)
val AzulCronoClaro = Color(0xFF62B6CB)
val FondoClaro = Color(0xFFF7F9FA)
```

`apps/android/app/src/main/java/com/crono/app/ui/theme/Theme.kt`:
```kotlin
package com.crono.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable

private val EsquemaClaro = lightColorScheme(
    primary = AzulCrono,
    secondary = AzulCronoClaro,
    background = FondoClaro,
)

private val EsquemaOscuro = darkColorScheme(
    primary = AzulCronoClaro,
    secondary = AzulCrono,
)

@Composable
fun CronoTheme(content: @Composable () -> Unit) {
    val colorScheme = if (isSystemInDarkTheme()) EsquemaOscuro else EsquemaClaro
    MaterialTheme(colorScheme = colorScheme, content = content)
}
```

- [ ] **Paso 5: `MainActivity.kt` placeholder (se reescribe por completo en la Tarea 4)**

```kotlin
package com.crono.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import com.crono.app.ui.theme.CronoTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            CronoTheme {
                Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    Text("Crono")
                }
            }
        }
    }
}
```

- [ ] **Paso 6: Bootstrapear el wrapper de Gradle (no hay un `gradle` de sistema instalado — hay que descargarlo una vez)**

Desde `apps/android/`:
```bash
curl -L -o /tmp/gradle-8.11.1-bin.zip https://services.gradle.org/distributions/gradle-8.11.1-bin.zip
unzip -q -o /tmp/gradle-8.11.1-bin.zip -d /tmp/gradle-bootstrap
/tmp/gradle-bootstrap/gradle-8.11.1/bin/gradle wrapper --gradle-version 8.11.1 --distribution-type bin
```

Esto genera `gradlew`, `gradlew.bat` y `gradle/wrapper/gradle-wrapper.properties` (con su jar) — de ahí en adelante, `./gradlew` es autosuficiente y no vuelve a necesitar el `gradle` descargado. Si `services.gradle.org` no es alcanzable desde este entorno, buscar un `gradle` de sistema alternativo (`where gradle` / `which gradle`) y usar ese en su lugar, ajustando la versión de `gradle wrapper --gradle-version` a la que esté disponible — si eso pasa, dejarlo anotado en el reporte de la tarea.

- [ ] **Paso 7: Apuntar al SDK local y verificar el build real**

```bash
cd apps/android
echo "sdk.dir=$(cygpath -m "$LOCALAPPDATA/Android/Sdk")" > local.properties
./gradlew assembleDebug
```

Expected: `BUILD SUCCESSFUL`, con el APK generado en `app/build/outputs/apk/debug/app-debug.apk`. Si alguna dependencia de las declaradas en el Paso 3 no resuelve o choca de versión, es la señal que esta tarea existe para atrapar: subir esa dependencia puntual a la siguiente versión estable compatible (buscarla si hace falta) y anotar en el reporte de la tarea qué versión terminó usándose y por qué difiere de la de este documento — no bloquear la tarea por esto.

- [ ] **Paso 8: Verificar que la app real arranca en el emulador confirmado (`Medium_Phone_API_36.1`)**

```bash
ANDROID_SDK="$(cygpath -m "$LOCALAPPDATA/Android/Sdk")"
"$ANDROID_SDK/emulator/emulator.exe" -avd Medium_Phone_API_36.1 -no-snapshot-load &
"$ANDROID_SDK/platform-tools/adb.exe" wait-for-device
"$ANDROID_SDK/platform-tools/adb.exe" shell 'while [ -z "$(getprop sys.boot_completed)" ]; do sleep 1; done'
"$ANDROID_SDK/platform-tools/adb.exe" install -r app/build/outputs/apk/debug/app-debug.apk
"$ANDROID_SDK/platform-tools/adb.exe" shell am start -n com.crono.app/.MainActivity
sleep 2
"$ANDROID_SDK/platform-tools/adb.exe" shell dumpsys activity activities | grep mResumedActivity
```

Expected: la línea de `mResumedActivity` contiene `com.crono.app/.MainActivity`, confirmando que la app real instaló y quedó en primer plano (no un crash inmediato). Dejar el emulador corriendo — las tareas siguientes lo reutilizan.

- [ ] **Paso 9: Commit**

```bash
git add apps/android
git commit -m "feat(android): andamiaje del proyecto Gradle/Kotlin/Compose con build verificado"
```

---

### Tarea 2: Login con supabase-kt y almacenamiento de sesión

**Files:**
- Create: `apps/android/app/src/main/java/com/crono/app/data/SupabaseClientProvider.kt`
- Create: `apps/android/app/src/main/java/com/crono/app/data/SesionStore.kt`
- Create: `apps/android/app/src/main/java/com/crono/app/ui/login/LoginViewModel.kt`
- Create: `apps/android/app/src/main/java/com/crono/app/ui/login/LoginScreen.kt`
- Create: `apps/android/app/src/test/java/com/crono/app/ui/login/LoginViewModelTest.kt`
- Modify: `apps/android/app/src/main/java/com/crono/app/MainActivity.kt` (reemplaza el `Text("Crono")` del placeholder por `LoginScreen`, solo para poder verificar esta tarea de forma aislada — la Tarea 4 vuelve a reescribir este archivo con la navegación completa)

**Interfaces:**
- Consumes: `CronoTheme` (Tarea 1, `com.crono.app.ui.theme`).
- Produces: `SesionStore` (constructor `SesionStore(context: Context)`, expone `val tokenActual: Flow<String?>`, `suspend fun guardarToken(token: String)`, `suspend fun borrarToken()`) — la Tarea 4 lo reutiliza tal cual. Produces: `LoginScreen(viewModel: LoginViewModel = viewModel(), alIniciarSesion: () -> Unit)` — la Tarea 4 la referencia desde el `NavHost`.

- [ ] **Paso 1: Cliente de Supabase (solo para auth)**

`apps/android/app/src/main/java/com/crono/app/data/SupabaseClientProvider.kt`:
```kotlin
package com.crono.app.data

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.createSupabaseClient

private const val SUPABASE_URL = "https://ibpmvipsnvjttjbxfklm.supabase.co"
private const val SUPABASE_ANON_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlicG12aXBzbnZqdHRqYnhma2xtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODczMTQ1MTUsImV4cCI6MjEwMjg5MDUxNX0.priM906BDTeLmA9cZQs-maXOIYLsHJIVTUAebhPZuKg"

object SupabaseClientProvider {
    val client: SupabaseClient by lazy {
        createSupabaseClient(supabaseUrl = SUPABASE_URL, supabaseKey = SUPABASE_ANON_KEY) {
            install(Auth) {
                alwaysAutoRefresh = false
                autoLoadFromStorage = false
            }
        }
    }
}
```

`SUPABASE_ANON_KEY` es la misma llave pública `NEXT_PUBLIC_SUPABASE_ANON_KEY` que ya usa `apps/web` — está diseñada para ser pública (RLS es la barrera real, no el secreto de esta llave), igual que ya viaja embebida en el bundle JS de la web.

- [ ] **Paso 2: Almacenamiento del token en DataStore**

`apps/android/app/src/main/java/com/crono/app/data/SesionStore.kt`:
```kotlin
package com.crono.app.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore(name = "crono_sesion")
private val CLAVE_TOKEN = stringPreferencesKey("access_token")

class SesionStore(private val context: Context) {
    val tokenActual: Flow<String?> = context.dataStore.data.map { it[CLAVE_TOKEN] }

    suspend fun guardarToken(token: String) {
        context.dataStore.edit { it[CLAVE_TOKEN] = token }
    }

    suspend fun borrarToken() {
        context.dataStore.edit { it.remove(CLAVE_TOKEN) }
    }
}
```

- [ ] **Paso 3: ViewModel de login, con la validación de campos como función pura testeable**

`apps/android/app/src/main/java/com/crono/app/ui/login/LoginViewModel.kt`:
```kotlin
package com.crono.app.ui.login

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.crono.app.data.SesionStore
import com.crono.app.data.SupabaseClientProvider
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.providers.builtin.Email
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

sealed interface EstadoLogin {
    data object Inicial : EstadoLogin
    data object Cargando : EstadoLogin
    data class Error(val mensaje: String) : EstadoLogin
    data object Exitoso : EstadoLogin
}

fun validarCampos(email: String, password: String): String? {
    if (email.isBlank() || password.isBlank()) return "Ingresa tu correo y tu contraseña"
    return null
}

class LoginViewModel(application: Application) : AndroidViewModel(application) {
    private val sesionStore = SesionStore(application)
    private val _estado = MutableStateFlow<EstadoLogin>(EstadoLogin.Inicial)
    val estado: StateFlow<EstadoLogin> = _estado

    fun iniciarSesion(email: String, password: String) {
        val errorValidacion = validarCampos(email, password)
        if (errorValidacion != null) {
            _estado.value = EstadoLogin.Error(errorValidacion)
            return
        }
        _estado.value = EstadoLogin.Cargando
        viewModelScope.launch {
            try {
                SupabaseClientProvider.client.auth.signInWith(Email) {
                    this.email = email
                    this.password = password
                }
                val token = SupabaseClientProvider.client.auth.currentSessionOrNull()?.accessToken
                if (token == null) {
                    _estado.value = EstadoLogin.Error("No se pudo iniciar sesión")
                    return@launch
                }
                sesionStore.guardarToken(token)
                _estado.value = EstadoLogin.Exitoso
            } catch (e: Exception) {
                _estado.value = EstadoLogin.Error("Correo o contraseña incorrectos")
            }
        }
    }
}
```

- [ ] **Paso 4: Pantalla de login**

`apps/android/app/src/main/java/com/crono/app/ui/login/LoginScreen.kt`:
```kotlin
package com.crono.app.ui.login

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel

@Composable
fun LoginScreen(viewModel: LoginViewModel = viewModel(), alIniciarSesion: () -> Unit) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    val estado by viewModel.estado.collectAsState()

    LaunchedEffect(estado) {
        if (estado is EstadoLogin.Exitoso) {
            alIniciarSesion()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("Crono", style = MaterialTheme.typography.headlineMedium)
        Spacer(modifier = Modifier.height(32.dp))
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Correo") },
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(modifier = Modifier.height(8.dp))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Contraseña") },
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(modifier = Modifier.height(16.dp))
        if (estado is EstadoLogin.Error) {
            Text(
                (estado as EstadoLogin.Error).mensaje,
                color = MaterialTheme.colorScheme.error
            )
            Spacer(modifier = Modifier.height(8.dp))
        }
        Button(
            onClick = { viewModel.iniciarSesion(email, password) },
            enabled = estado !is EstadoLogin.Cargando,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(if (estado is EstadoLogin.Cargando) "Ingresando..." else "Ingresar")
        }
        Spacer(modifier = Modifier.height(16.dp))
        Text(
            "¿Olvidaste tu contraseña? Recupérala desde la web de Crono, en /olvide-contrasena.",
            style = MaterialTheme.typography.bodySmall
        )
    }
}
```

- [ ] **Paso 5: Prueba unitaria de la validación (sin red, sin tocar Supabase)**

`apps/android/app/src/test/java/com/crono/app/ui/login/LoginViewModelTest.kt`:
```kotlin
package com.crono.app.ui.login

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LoginViewModelTest {
    @Test
    fun `campos vacios devuelven mensaje de error`() {
        assertEquals("Ingresa tu correo y tu contraseña", validarCampos("", ""))
        assertEquals("Ingresa tu correo y tu contraseña", validarCampos("a@b.com", ""))
        assertEquals("Ingresa tu correo y tu contraseña", validarCampos("", "clave123"))
    }

    @Test
    fun `campos completos no devuelven error`() {
        assertNull(validarCampos("a@b.com", "clave123"))
    }
}
```

Run: `./gradlew testDebugUnitTest --tests "com.crono.app.ui.login.LoginViewModelTest"`
Expected: `BUILD SUCCESSFUL`, 2 pruebas pasan.

- [ ] **Paso 6: Conectar `MainActivity` a `LoginScreen` solo para verificar esta tarea**

Reemplazar el contenido de `apps/android/app/src/main/java/com/crono/app/MainActivity.kt`:
```kotlin
package com.crono.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import com.crono.app.ui.login.LoginScreen
import com.crono.app.ui.theme.CronoTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            CronoTheme {
                Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    LoginScreen(alIniciarSesion = {})
                }
            }
        }
    }
}
```

(`alIniciarSesion = {}` es intencional aquí — no hay a dónde navegar todavía, eso lo agrega la Tarea 4. Esta versión de `MainActivity` solo existe para poder instalar y ver la pantalla de login real en el emulador.)

- [ ] **Paso 7: Build real + instalar en el emulador (ya debería seguir corriendo desde la Tarea 1)**

```bash
cd apps/android
./gradlew assembleDebug
ANDROID_SDK="$(cygpath -m "$LOCALAPPDATA/Android/Sdk")"
"$ANDROID_SDK/platform-tools/adb.exe" install -r app/build/outputs/apk/debug/app-debug.apk
"$ANDROID_SDK/platform-tools/adb.exe" shell am start -n com.crono.app/.MainActivity
```
Expected: `BUILD SUCCESSFUL`, instalación sin errores. **No hace falta iniciar sesión real en esta tarea** — la Tarea 5 (manual, con el usuario) es donde se prueba un login real con las credenciales verdaderas, para no gastar intentos contra el rate limit de Supabase Auth más de las veces necesarias.

- [ ] **Paso 8: Commit**

```bash
git add apps/android
git commit -m "feat(android): login con supabase-kt y almacenamiento del token en DataStore"
```

---

### Tarea 3: Cliente de la API de Crono (Ktor) y modelos de datos

**Files:**
- Create: `apps/android/app/src/main/java/com/crono/app/data/ApiModels.kt`
- Create: `apps/android/app/src/main/java/com/crono/app/data/CronoApiClient.kt`
- Create: `apps/android/app/src/test/java/com/crono/app/data/CronoApiClientTest.kt`

**Interfaces:**
- Produces: `data class Fichaje(id, fecha, ingreso, salida_almuerzo, regreso_almuerzo, salida)`, `data class MeResponse(userId, email, memberships: List<Membresia>)`, `data class Membresia(org_id, rol, organizations: Organizacion?)` — la Tarea 4 los consume tal cual. Produces: `class CronoApiClient(baseUrl: String = CRONO_BASE_URL, client: HttpClient = <cliente OkHttp real>)` con `suspend fun obtenerMe(token: String): ApiResult<MeResponse>`, `suspend fun listarFichajes(token: String, orgId: String, mes: Int, anio: Int): ApiResult<TimeEntriesResponse>`, `suspend fun marcar(token: String, orgId: String, tipo: String): ApiResult<Fichaje>` — la Tarea 4 los llama desde `FichajeViewModel`. Produces: `sealed interface ApiResult<out T>` con `Exito<T>(datos: T)` y `Fallo(mensaje: String)`.

Las formas exactas de JSON de abajo están tomadas directamente de las rutas ya construidas y probadas en `apps/web` (`app/api/me/route.ts`, `app/api/time-entries/route.ts`, `app/api/time-entries/marcar/route.ts`) — no son un contrato hipotético.

- [ ] **Paso 1: Modelos de datos**

`apps/android/app/src/main/java/com/crono/app/data/ApiModels.kt`:
```kotlin
package com.crono.app.data

import kotlinx.serialization.Serializable

@Serializable
data class Organizacion(val nombre: String? = null)

@Serializable
data class Membresia(
    val org_id: String,
    val rol: String,
    val organizations: Organizacion? = null
)

@Serializable
data class MeResponse(
    val userId: String,
    val email: String? = null,
    val memberships: List<Membresia> = emptyList()
)

@Serializable
data class Fichaje(
    val id: String,
    val fecha: String,
    val ingreso: String? = null,
    val salida_almuerzo: String? = null,
    val regreso_almuerzo: String? = null,
    val salida: String? = null
)

@Serializable
data class TimeEntriesResponse(val entries: List<Fichaje> = emptyList())

@Serializable
data class MarcarRequest(val orgId: String, val tipo: String)

@Serializable
data class ErrorResponse(val error: String)
```

- [ ] **Paso 2: Cliente HTTP**

`apps/android/app/src/main/java/com/crono/app/data/CronoApiClient.kt`:
```kotlin
package com.crono.app.data

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.request.url
import io.ktor.client.statement.HttpResponse
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json

const val CRONO_BASE_URL = "http://10.0.2.2:3000"

sealed interface ApiResult<out T> {
    data class Exito<T>(val datos: T) : ApiResult<T>
    data class Fallo(val mensaje: String) : ApiResult<Nothing>
}

class CronoApiClient(
    private val baseUrl: String = CRONO_BASE_URL,
    private val client: HttpClient = HttpClient(OkHttp) {
        install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true }) }
    }
) {
    private suspend inline fun <reified T> leerRespuesta(respuesta: HttpResponse): ApiResult<T> {
        return if (respuesta.status.isSuccess()) {
            ApiResult.Exito(respuesta.body())
        } else {
            val mensaje = try {
                respuesta.body<ErrorResponse>().error
            } catch (e: Exception) {
                "Error de servidor (${respuesta.status.value})"
            }
            ApiResult.Fallo(mensaje)
        }
    }

    suspend fun obtenerMe(token: String): ApiResult<MeResponse> {
        val respuesta = client.get("$baseUrl/api/me") {
            header("Authorization", "Bearer $token")
        }
        return leerRespuesta(respuesta)
    }

    suspend fun listarFichajes(token: String, orgId: String, mes: Int, anio: Int): ApiResult<TimeEntriesResponse> {
        val respuesta = client.get("$baseUrl/api/time-entries") {
            header("Authorization", "Bearer $token")
            url {
                parameters.append("orgId", orgId)
                parameters.append("mes", mes.toString())
                parameters.append("anio", anio.toString())
            }
        }
        return leerRespuesta(respuesta)
    }

    suspend fun marcar(token: String, orgId: String, tipo: String): ApiResult<Fichaje> {
        val respuesta = client.post("$baseUrl/api/time-entries/marcar") {
            header("Authorization", "Bearer $token")
            contentType(ContentType.Application.Json)
            setBody(MarcarRequest(orgId, tipo))
        }
        return leerRespuesta(respuesta)
    }
}
```

`baseUrl` y `client` son parámetros con valor por defecto reales (no solo para tests): el valor por defecto es el cliente OkHttp real contra `10.0.2.2:3000`, y la prueba unitaria de abajo inyecta un `HttpClient` con un motor falso (`MockEngine`) en su lugar — así se prueba el parseo/manejo de errores de `CronoApiClient` sin tocar la red ni el backend real.

- [ ] **Paso 3: Pruebas unitarias con un motor HTTP falso (sin red, sin backend corriendo)**

`apps/android/app/src/test/java/com/crono/app/data/CronoApiClientTest.kt`:
```kotlin
package com.crono.app.data

import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CronoApiClientTest {

    private fun clienteConRespuesta(status: HttpStatusCode, cuerpo: String): CronoApiClient {
        val engine = MockEngine { _: HttpRequestData ->
            respond(
                content = cuerpo,
                status = status,
                headers = headersOf(HttpHeaders.ContentType, "application/json")
            )
        }
        val httpClient = HttpClient(engine) {
            install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true }) }
        }
        return CronoApiClient(client = httpClient)
    }

    @Test
    fun `obtenerMe exitoso parsea las membresias`() = runTest {
        val cliente = clienteConRespuesta(
            HttpStatusCode.OK,
            """{"userId":"u1","email":"a@b.com","memberships":[{"org_id":"o1","rol":"empleado","organizations":{"nombre":"Acme"}}]}"""
        )
        val resultado = cliente.obtenerMe("token-falso")
        assertTrue(resultado is ApiResult.Exito)
        val datos = (resultado as ApiResult.Exito).datos
        assertEquals("u1", datos.userId)
        assertEquals("empleado", datos.memberships[0].rol)
        assertEquals("Acme", datos.memberships[0].organizations?.nombre)
    }

    @Test
    fun `obtenerMe con 401 devuelve el mensaje de error del servidor`() = runTest {
        val cliente = clienteConRespuesta(HttpStatusCode.Unauthorized, """{"error":"No autenticado"}""")
        val resultado = cliente.obtenerMe("token-invalido")
        assertTrue(resultado is ApiResult.Fallo)
        assertEquals("No autenticado", (resultado as ApiResult.Fallo).mensaje)
    }

    @Test
    fun `marcar exitoso devuelve el fichaje actualizado`() = runTest {
        val cliente = clienteConRespuesta(
            HttpStatusCode.OK,
            """{"id":"f1","fecha":"2026-08-25","ingreso":"2026-08-25T13:00:00.000Z","salida_almuerzo":null,"regreso_almuerzo":null,"salida":null}"""
        )
        val resultado = cliente.marcar("token-falso", "org1", "ingreso")
        assertTrue(resultado is ApiResult.Exito)
        assertEquals("2026-08-25T13:00:00.000Z", (resultado as ApiResult.Exito).datos.ingreso)
    }

    @Test
    fun `marcar con 400 devuelve el mensaje de validacion del servidor`() = runTest {
        val cliente = clienteConRespuesta(HttpStatusCode.BadRequest, """{"error":"Ya marcaste tu ingreso hoy"}""")
        val resultado = cliente.marcar("token-falso", "org1", "ingreso")
        assertTrue(resultado is ApiResult.Fallo)
        assertEquals("Ya marcaste tu ingreso hoy", (resultado as ApiResult.Fallo).mensaje)
    }
}
```

Run: `./gradlew testDebugUnitTest --tests "com.crono.app.data.CronoApiClientTest"`
Expected: `BUILD SUCCESSFUL`, 4 pruebas pasan.

- [ ] **Paso 4: Build completo (por si algo en `data/` rompió la compilación de `ui/`)**

```bash
cd apps/android
./gradlew assembleDebug testDebugUnitTest
```
Expected: `BUILD SUCCESSFUL`.

- [ ] **Paso 5: Commit**

```bash
git add apps/android
git commit -m "feat(android): cliente HTTP de la API de Crono con pruebas de parseo"
```

---

### Tarea 4: Pantalla de fichaje, navegación completa y README

**Files:**
- Create: `apps/android/app/src/main/java/com/crono/app/data/FechaColombia.kt`
- Create: `apps/android/app/src/main/java/com/crono/app/ui/fichaje/FichajeViewModel.kt`
- Create: `apps/android/app/src/main/java/com/crono/app/ui/fichaje/FichajeScreen.kt`
- Modify: `apps/android/app/src/main/java/com/crono/app/MainActivity.kt` (reescritura completa — reemplaza la versión de la Tarea 2 que solo mostraba `LoginScreen`)
- Create: `apps/android/README.md`

**Interfaces:**
- Consumes: `SesionStore` (Tarea 2), `CronoApiClient` + `ApiResult` + `Fichaje` + `MeResponse` (Tarea 3), `LoginScreen` (Tarea 2), `CronoTheme` (Tarea 1).
- Produces: `FichajeScreen(viewModel: FichajeViewModel = viewModel(), alCerrarSesion: () -> Unit)`, montado por `MainActivity` en la ruta `"fichaje"` del `NavHost`.

- [ ] **Paso 1: Helper de fecha/hora de Colombia (UTC-5, sin horario de verano)**

`apps/android/app/src/main/java/com/crono/app/data/FechaColombia.kt`:
```kotlin
package com.crono.app.data

import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

// Colombia es UTC-5 todo el año, sin horario de verano. El patrón correcto
// es desplazar el instante UTC por el offset y leer los campos del
// instante YA desplazado — nunca recortar un string asumiendo que ya está
// en hora local (ese error ya costó un bug real de 5 horas en la web, ver
// apps/web/lib/colombia-fecha.ts).
private val OFFSET_COLOMBIA = ZoneOffset.ofHours(-5)
private val FORMATO_FECHA = DateTimeFormatter.ISO_LOCAL_DATE
private val FORMATO_HORA = DateTimeFormatter.ofPattern("HH:mm")

fun fechaHoyColombia(instante: Instant = Instant.now()): String {
    return instante.atOffset(OFFSET_COLOMBIA).toLocalDate().format(FORMATO_FECHA)
}

fun mesYAnioColombia(instante: Instant = Instant.now()): Pair<Int, Int> {
    val fecha = instante.atOffset(OFFSET_COLOMBIA).toLocalDate()
    return fecha.monthValue to fecha.year
}

fun horaColombia(isoInstant: String?): String {
    if (isoInstant == null) return "--:--"
    return Instant.parse(isoInstant).atOffset(OFFSET_COLOMBIA).format(FORMATO_HORA)
}
```

- [ ] **Paso 2: ViewModel de la pantalla de fichaje**

`apps/android/app/src/main/java/com/crono/app/ui/fichaje/FichajeViewModel.kt`:
```kotlin
package com.crono.app.ui.fichaje

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.crono.app.data.ApiResult
import com.crono.app.data.CronoApiClient
import com.crono.app.data.Fichaje
import com.crono.app.data.SesionStore
import com.crono.app.data.fechaHoyColombia
import com.crono.app.data.mesYAnioColombia
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

sealed interface EstadoFichaje {
    data object Cargando : EstadoFichaje
    data class NoAutorizado(val mensaje: String) : EstadoFichaje
    data class SoloWeb(val rol: String) : EstadoFichaje
    data class Listo(
        val organizacion: String,
        val fichajeHoy: Fichaje?,
        val marcando: Boolean = false,
        val error: String? = null
    ) : EstadoFichaje
}

class FichajeViewModel(application: Application) : AndroidViewModel(application) {
    private val sesionStore = SesionStore(application)
    private val api = CronoApiClient()
    private val _estado = MutableStateFlow<EstadoFichaje>(EstadoFichaje.Cargando)
    val estado: StateFlow<EstadoFichaje> = _estado

    private var token: String? = null
    private var orgId: String? = null

    fun cargar() {
        viewModelScope.launch {
            val tokenActual = sesionStore.tokenActual.first()
            if (tokenActual == null) {
                _estado.value = EstadoFichaje.NoAutorizado("No hay sesión activa")
                return@launch
            }
            token = tokenActual

            when (val me = api.obtenerMe(tokenActual)) {
                is ApiResult.Fallo -> {
                    sesionStore.borrarToken()
                    _estado.value = EstadoFichaje.NoAutorizado(me.mensaje)
                }
                is ApiResult.Exito -> {
                    val membresia = me.datos.memberships.firstOrNull()
                    if (membresia == null) {
                        _estado.value = EstadoFichaje.NoAutorizado("Tu cuenta no pertenece a ninguna organización")
                        return@launch
                    }
                    if (membresia.rol != "empleado") {
                        _estado.value = EstadoFichaje.SoloWeb(membresia.rol)
                        return@launch
                    }
                    orgId = membresia.org_id
                    cargarFichajeDeHoy(membresia.organizations?.nombre ?: "tu organización")
                }
            }
        }
    }

    private suspend fun cargarFichajeDeHoy(nombreOrganizacion: String) {
        val tokenActual = token ?: return
        val orgActual = orgId ?: return
        val (mes, anio) = mesYAnioColombia()
        val hoy = fechaHoyColombia()

        when (val entries = api.listarFichajes(tokenActual, orgActual, mes, anio)) {
            is ApiResult.Fallo -> {
                _estado.value = EstadoFichaje.Listo(nombreOrganizacion, fichajeHoy = null, error = entries.mensaje)
            }
            is ApiResult.Exito -> {
                val fichajeHoy = entries.datos.entries.find { it.fecha == hoy }
                _estado.value = EstadoFichaje.Listo(nombreOrganizacion, fichajeHoy)
            }
        }
    }

    fun marcar(tipo: String) {
        val actual = _estado.value
        if (actual !is EstadoFichaje.Listo || actual.marcando) return
        val tokenActual = token ?: return
        val orgActual = orgId ?: return

        _estado.value = actual.copy(marcando = true, error = null)
        viewModelScope.launch {
            when (val resultado = api.marcar(tokenActual, orgActual, tipo)) {
                is ApiResult.Fallo -> {
                    val estadoActual = _estado.value
                    if (estadoActual is EstadoFichaje.Listo) {
                        _estado.value = estadoActual.copy(marcando = false, error = resultado.mensaje)
                    }
                }
                is ApiResult.Exito -> {
                    val estadoActual = _estado.value
                    if (estadoActual is EstadoFichaje.Listo) {
                        _estado.value = estadoActual.copy(marcando = false, fichajeHoy = resultado.datos, error = null)
                    }
                }
            }
        }
    }

    fun cerrarSesion(alCerrarSesion: () -> Unit) {
        viewModelScope.launch {
            sesionStore.borrarToken()
            alCerrarSesion()
        }
    }
}
```

- [ ] **Paso 3: Pantalla de fichaje — mismo estado habilitado/deshabilitado de los 4 botones que ya usa `apps/web/app/bienvenida/page.tsx`**

`apps/android/app/src/main/java/com/crono/app/ui/fichaje/FichajeScreen.kt`:
```kotlin
package com.crono.app.ui.fichaje

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.crono.app.data.horaColombia

@Composable
fun FichajeScreen(viewModel: FichajeViewModel = viewModel(), alCerrarSesion: () -> Unit) {
    val estado by viewModel.estado.collectAsState()

    LaunchedEffect(Unit) { viewModel.cargar() }

    when (val estadoActual = estado) {
        is EstadoFichaje.Cargando -> {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
        }
        is EstadoFichaje.NoAutorizado -> {
            Column(
                modifier = Modifier.fillMaxSize().padding(24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(estadoActual.mensaje)
                Spacer(modifier = Modifier.height(16.dp))
                Button(onClick = { viewModel.cerrarSesion(alCerrarSesion) }) {
                    Text("Volver a ingresar")
                }
            }
        }
        is EstadoFichaje.SoloWeb -> {
            Column(
                modifier = Modifier.fillMaxSize().padding(24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text("Tu cuenta (${estadoActual.rol}) administra la organización.")
                Spacer(modifier = Modifier.height(8.dp))
                Text("Usa la web de Crono para ver calendarios y aprobar fichajes.")
                Spacer(modifier = Modifier.height(16.dp))
                Button(onClick = { viewModel.cerrarSesion(alCerrarSesion) }) {
                    Text("Cerrar sesión")
                }
            }
        }
        is EstadoFichaje.Listo -> {
            val f = estadoActual.fichajeHoy
            Column(modifier = Modifier.fillMaxSize().padding(24.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(estadoActual.organizacion, style = MaterialTheme.typography.titleMedium)
                    TextButton(onClick = { viewModel.cerrarSesion(alCerrarSesion) }) {
                        Text("Cerrar sesión")
                    }
                }
                Spacer(modifier = Modifier.height(24.dp))
                Text("Jornada de hoy", style = MaterialTheme.typography.headlineSmall)
                Spacer(modifier = Modifier.height(8.dp))
                Text("Ingreso: ${horaColombia(f?.ingreso)}")
                Text("Salida a almuerzo: ${horaColombia(f?.salida_almuerzo)}")
                Text("Regreso de almuerzo: ${horaColombia(f?.regreso_almuerzo)}")
                Text("Salida: ${horaColombia(f?.salida)}")
                Spacer(modifier = Modifier.height(24.dp))

                if (estadoActual.error != null) {
                    Text(estadoActual.error, color = MaterialTheme.colorScheme.error)
                    Spacer(modifier = Modifier.height(8.dp))
                }

                Button(
                    onClick = { viewModel.marcar("ingreso") },
                    enabled = !estadoActual.marcando && f?.ingreso == null,
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Marcar ingreso") }
                Spacer(modifier = Modifier.height(8.dp))
                Button(
                    onClick = { viewModel.marcar("salida_almuerzo") },
                    enabled = !estadoActual.marcando && f?.ingreso != null && f.salida_almuerzo == null && f.salida == null,
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Marcar salida a almuerzo") }
                Spacer(modifier = Modifier.height(8.dp))
                Button(
                    onClick = { viewModel.marcar("regreso_almuerzo") },
                    enabled = !estadoActual.marcando && f?.salida_almuerzo != null && f.regreso_almuerzo == null,
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Marcar regreso de almuerzo") }
                Spacer(modifier = Modifier.height(8.dp))
                Button(
                    onClick = { viewModel.marcar("salida") },
                    enabled = !estadoActual.marcando && f?.ingreso != null && f.salida == null &&
                        !(f.salida_almuerzo != null && f.regreso_almuerzo == null),
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Marcar salida") }
            }
        }
    }
}
```

- [ ] **Paso 4: `MainActivity` con navegación completa — si ya hay un token guardado, arranca directo en fichaje**

Reemplazar por completo `apps/android/app/src/main/java/com/crono/app/MainActivity.kt`:
```kotlin
package com.crono.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.crono.app.data.SesionStore
import com.crono.app.ui.fichaje.FichajeScreen
import com.crono.app.ui.login.LoginScreen
import com.crono.app.ui.theme.CronoTheme
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val sesionStore = SesionStore(applicationContext)
        val haySesion = runBlocking { sesionStore.tokenActual.first() != null }
        val destinoInicial = if (haySesion) "fichaje" else "login"

        setContent {
            CronoTheme {
                Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    val navController = rememberNavController()
                    NavHost(navController = navController, startDestination = destinoInicial) {
                        composable("login") {
                            LoginScreen(alIniciarSesion = {
                                navController.navigate("fichaje") {
                                    popUpTo("login") { inclusive = true }
                                }
                            })
                        }
                        composable("fichaje") {
                            FichajeScreen(alCerrarSesion = {
                                navController.navigate("login") {
                                    popUpTo("fichaje") { inclusive = true }
                                }
                            })
                        }
                    }
                }
            }
        }
    }
}
```

`runBlocking` en `onCreate` es una lectura local de disco (DataStore), no de red — un costo mínimo y único en el arranque en frío, aceptable para esta primera versión; no es un placeholder, es la forma más simple de resolver "¿hay sesión guardada?" antes de decidir la pantalla inicial.

- [ ] **Paso 5: README de la app**

`apps/android/README.md`:
```markdown
# Crono — App Android (empleado)

App nativa Kotlin + Jetpack Compose para que un empleado fiche su jornada
desde el celular. Solo cubre el flujo de empleado — el panel de
administrador sigue siendo la web (`apps/web`). Ver
`docs/superpowers/specs/2026-08-20-crono-android-app-design.md` y su
actualización del 2026-08-25 para el diseño completo.

## Requisitos

- Android Studio (o el SDK de Android instalado por separado) con las
  plataformas 26+ y, idealmente, 36.
- JDK 17 (el que trae empaquetado Android Studio sirve).

## Abrir el proyecto

Abre la carpeta `apps/android/` directamente en Android Studio — **no**
la raíz del repo. Este proyecto Gradle es independiente del workspace de
pnpm (ver estructura de carpetas en el diseño original, §5).

## Correr contra el backend local

La app apunta por defecto a `http://10.0.2.2:3000` (`CRONO_BASE_URL` en
`app/src/main/java/com/crono/app/data/CronoApiClient.kt`), el alias que
usa el emulador de Android para llegar al `localhost` de la máquina host.
Antes de correr la app en el emulador:

1. `pnpm --filter @crono/web dev` desde la raíz del repo (backend en
   `http://localhost:3000`).
2. Correr la app Android en el emulador (nunca en un celular físico
   contra `10.0.2.2` — ese alias solo existe dentro del emulador).

Para apuntar a un backend desplegado (Vercel), cambiar `CRONO_BASE_URL`
a la URL real (HTTPS) — con HTTPS no hace falta el permiso de tráfico
sin cifrar que hoy tiene la app solo para las pruebas locales por HTTP.

## Qué NO tiene todavía (a propósito)

- **Cola local para reintentar un fichaje fallido por señal.** Si
  `POST /marcar` falla, la app muestra el error y el empleado reintenta
  a mano — igual que la web hoy. Queda para un plan aparte (ver diseño
  actualizado, §6).
- **Renovación de sesión.** El token de acceso se guarda una vez al
  iniciar sesión y no se renueva — cuando expire (una hora, por defecto
  de Supabase), la próxima llamada a la API devolverá 401 y hay que
  volver a iniciar sesión. Aceptable para un primer recorrido probado
  con usuarios reales; renovación automática queda para cuando el uso
  real lo pida.
- **Recuperar contraseña dentro de la app.** Se remite a la web (ver
  diseño actualizado, §5) — no hay flujo nativo de "olvidé mi
  contraseña".
- **Pruebas de UI de Compose instrumentadas.** El motor de decisiones
  (habilitar/deshabilitar botones, parseo de respuestas de la API) está
  cubierto por pruebas unitarias reales (`CronoApiClientTest`,
  `LoginViewModelTest`); las pruebas de interacción de UI en el
  emulador quedan para cuando haya más pantallas que justifiquen el
  esfuerzo de mantenerlas.

## Pruebas

```
./gradlew testDebugUnitTest
```
```

- [ ] **Paso 6: Build + pruebas completas**

```bash
cd apps/android
./gradlew assembleDebug testDebugUnitTest
```
Expected: `BUILD SUCCESSFUL`, las 6 pruebas unitarias (2 de `LoginViewModelTest` + 4 de `CronoApiClientTest`) pasan.

- [ ] **Paso 7: Instalar la versión final en el emulador (verificación automatizada — sin login real todavía)**

```bash
ANDROID_SDK="$(cygpath -m "$LOCALAPPDATA/Android/Sdk")"
"$ANDROID_SDK/platform-tools/adb.exe" install -r app/build/outputs/apk/debug/app-debug.apk
"$ANDROID_SDK/platform-tools/adb.exe" shell am start -n com.crono.app/.MainActivity
sleep 2
"$ANDROID_SDK/platform-tools/adb.exe" shell dumpsys activity activities | grep mResumedActivity
```
Expected: `mResumedActivity` muestra `com.crono.app/.MainActivity` — sin sesión guardada (instalación limpia con `-r` sobre una app que nunca inició sesión), debería arrancar en la pantalla de login. La Tarea 5 (con el usuario) es donde se prueba el login real y el flujo completo.

- [ ] **Paso 8: Commit**

```bash
git add apps/android
git commit -m "feat(android): pantalla de fichaje, navegacion completa y README"
```

---

### Tarea 5: Verificación manual end-to-end (interactiva con el usuario — no se despacha a un subagente)

**Por qué esta tarea es distinta a las demás:** necesita las contraseñas reales de dos cuentas de prueba que solo el usuario conoce (un subagente no puede iniciar sesión real por su cuenta), y necesita confirmación visual real de lo que aparece en la pantalla del emulador — igual que la verificación manual final de los planes anteriores (fichaje-cierre-periodo, cuenta-y-política-salarial). Esta tarea la ejecuta la sesión controladora (yo) guiando al usuario paso a paso, no un subagente independiente.

**Cuentas de prueba reales ya existentes** (ver memoria del proyecto):
- `juanfe.gutierrez+aceptar@gmail.com` — rol `empleado` en la organización "Empresa de verificación aceptación".
- `juanfe.gutierrez@gmail.com` — rol `owner` en esa misma organización.

**Checklist:**

- [ ] Confirmar que `pnpm --filter @crono/web dev` está corriendo en `http://localhost:3000` (si no, arrancarlo).
- [ ] Desinstalar cualquier versión previa de la app del emulador para partir de un estado limpio de DataStore: `adb uninstall com.crono.app`, luego reinstalar la última APK (`adb install app/build/outputs/apk/debug/app-debug.apk`).
- [ ] Abrir la app en el emulador, iniciar sesión real con `juanfe.gutierrez+aceptar@gmail.com` (el usuario escribe la contraseña real en el emulador). Confirmar que navega a la pantalla de fichaje sin errores.
- [ ] Confirmar que el nombre de la organización mostrado coincide con "Empresa de verificación aceptación", y que el estado de "Jornada de hoy" coincide con lo que ya existe para esa fecha (si el usuario ya fichó hoy desde la web en una sesión anterior, debe verse reflejado aquí también — misma fuente de datos).
- [ ] Tocar "Marcar ingreso" (o el primer botón que esté habilitado según el estado del día). Confirmar que la hora mostrada se actualiza con una hora real de Colombia, y que el botón queda deshabilitado tras la marca.
- [ ] Con un navegador aparte, entrar a `http://localhost:3000/bienvenida` (o `/dashboard` si el usuario entra como owner) con la misma cuenta de empleado y confirmar que la web muestra exactamente la misma hora que acaba de marcarse desde Android — prueba de que ambos clientes leen y escriben sobre los mismos datos reales a través del mismo backend.
- [ ] Cerrar la app por completo (no solo minimizar — forzar detención desde Ajustes o `adb shell am force-stop com.crono.app`) y volver a abrirla. Confirmar que **no** vuelve a pedir login — debe entrar directo a la pantalla de fichaje (prueba de que el token guardado en DataStore sobrevive a un reinicio del proceso).
- [ ] Tocar "Cerrar sesión". Confirmar que vuelve a la pantalla de login y que, si se cierra y reabre la app después de esto, sí vuelve a pedir login (el token se borró de verdad).
- [ ] Iniciar sesión con la otra cuenta de prueba, `juanfe.gutierrez@gmail.com` (rol `owner`). Confirmar que la app muestra el mensaje de "usa la web" en vez de la pantalla de fichaje — prueba de que el bloqueo de rol funciona con una cuenta real, no solo en teoría.
- [ ] Si algo de lo anterior falla, diagnosticar y corregir en este mismo momento (no dejarlo pendiente) — igual que las tareas anteriores del proyecto, un hallazgo real en la verificación manual final se arregla antes de dar por cerrado el plan, no después.
- [ ] Una vez todo lo anterior pasa, invocar `superpowers:finishing-a-development-branch` para decidir cómo integrar la rama (fusionar localmente, igual que los 8 planes anteriores de esta sesión, es lo esperado — pero la decisión es del usuario, no automática).
