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

## `local.properties` (hace falta antes del primer build por línea de comandos)

Gradle necesita saber dónde está el SDK de Android, y eso vive en
`apps/android/local.properties`, que **no se versiona** (la ruta cambia
en cada máquina). Android Studio lo genera solo al abrir el proyecto;
si vas a compilar desde la terminal sin haberlo abierto antes, el build
falla con `SDK location not found` hasta que lo crees a mano:

```bash
echo "sdk.dir=$(cygpath -m "$LOCALAPPDATA/Android/Sdk")" > local.properties
```

En Windows, créalo con un editor que guarde **sin BOM** (o con el `echo`
de arriba desde Git Bash). `Set-Content -Encoding utf8` de PowerShell 5.1
escribe un BOM al inicio, y Java lo lee como parte del nombre de la
primera propiedad — el build sigue fallando con el mismo
`SDK location not found` aunque el archivo se vea correcto.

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
a la URL real (HTTPS). Ojo: pasar a HTTPS **no** desactiva por sí solo
el permiso de tráfico sin cifrar (`usesCleartextTraffic`) que hoy tiene
la app para las pruebas locales por HTTP — ese flag sigue siendo
permisivo hasta que alguien lo quite explícitamente del manifest. Antes
de publicar cualquier build real hay que **eliminar** ese permiso (ver
nota de "Antes de un release real" más abajo), no asumir que dejar de
usar HTTP alcanza.

## Qué NO tiene todavía (a propósito)

- **Cola local para reintentar un fichaje fallido por señal.** Si
  `POST /marcar` falla, la app muestra el error y el empleado reintenta
  a mano — igual que la web hoy. Queda para un plan aparte (ver diseño
  actualizado, §6).
- **Renovación de sesión.** El token de acceso se guarda una vez al
  iniciar sesión y no se renueva — cuando expire (una hora, por defecto
  de Supabase), la próxima llamada a la API devolverá 401. La app ya
  detecta ese 401 y lleva al empleado de vuelta a la pantalla de login
  (botón "Volver a ingresar"), así que la sesión expirada tiene una
  salida clara aunque no haya renovación automática. Aceptable para un
  primer recorrido probado con usuarios reales; renovación automática
  queda para cuando el uso real lo pida.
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

## Antes de un release real

Hoy `CRONO_BASE_URL` es una constante fija en el código y
`usesCleartextTraffic="true"` está en el manifest principal (sin
separar por build type) — esto fue diferido a propósito mientras la
app solo se prueba contra el backend local. Antes de publicar cualquier
build real hace falta:

- Mover `CRONO_BASE_URL` a un `buildConfigField` distinto por build type
  (debug → `http://10.0.2.2:3000`, release → la URL HTTPS real).
- Mover el permiso de tráfico sin cifrar a un manifest **solo de
  debug** (`src/debug/AndroidManifest.xml`), para que el build de
  release nunca lo incluya.

Ninguno de los dos está hecho todavía — es trabajo pendiente antes de
cualquier build de producción, no una tarea ya completada.
