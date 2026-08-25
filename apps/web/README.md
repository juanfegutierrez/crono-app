# apps/web

App Next.js de Crono. Consume `packages/domain` (motor de liquidación) y el
proyecto Supabase `crono` (ref `ibpmvipsnvjttjbxfklm`) — esquema y RLS ya
aplicados desde `supabase/migrations`.

## Desarrollo local

Necesita `apps/web/.env.local` (no se versiona) con las credenciales del
proyecto Supabase real, cinco variables:

| Variable | Para qué |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto, la lee el código de la app |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave anónima, la lee el código de la app |
| `SUPABASE_URL` | La misma URL, solo para el arnés de pruebas |
| `SUPABASE_ANON_KEY` | La misma clave anónima, solo para el arnés de pruebas |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave de servicio (se salta RLS), solo para el arnés de pruebas |

Las dos `NEXT_PUBLIC_*` son las que consume la app en sí —
`lib/supabase/client.ts`, `lib/supabase/server.ts` y `middleware.ts`. Las
tres sin prefijo las lee únicamente Vitest, vía el `loadEnv` de
`vitest.config.ts`; el servidor de Next no las usa. La clave de servicio
nunca debe llegar al navegador: por eso no lleva el prefijo `NEXT_PUBLIC_`.

```bash
pnpm --filter @crono/web run dev
```

## Pruebas

```bash
pnpm --filter @crono/web run test
```

Son pruebas de integración contra el proyecto Supabase real (crean y
borran usuarios de prueba con `service_role` — ver `test/helpers.ts`), no
simulaciones. Las rutas de API en sí (con cookies reales de navegador) se
verifican a mano arrancando el servidor de desarrollo — ver la sección
siguiente.

## Redirect URLs de Supabase (invitación de empleados, recuperar contraseña)

`POST /api/employees/invite` (`app/api/employees/invite/route.ts`) le pasa
`redirectTo: \`${origin}/aceptar-invitacion\`` a
`admin.auth.admin.inviteUserByEmail`, y `/olvide-contrasena` le pasa
`redirectTo: \`${origin}/restablecer-contrasena\`` a
`resetPasswordForEmail`. Supabase **ignora en silencio** cualquier
`redirectTo` que no esté en la lista de permitidos del proyecto — no hay
error, ni en el request ni en el correo — y en su lugar usa el Site URL
configurado por defecto, que no tiene ninguna página capaz de completar
el flujo.

Por eso, cualquier origen desde el que corra la app (puerto de dev,
dominio de staging, dominio de producción) debe estar en el proyecto
Supabase real, en el dashboard: **Authentication → URL Configuration →
Redirect URLs**. Para desarrollo local un comodín como
`http://localhost:3100/**` funciona. Esto ya causó dos ciclos completos
de debugging durante el desarrollo de este proyecto — una vez con la
lista vacía (aceptación de invitación), y otra vez con la lista
apuntando a un puerto (`3100`) distinto al que realmente corría `next
dev` esa sesión (`3000`), durante la verificación manual del flujo de
recuperar contraseña. La lista real hoy incluye ambos puertos
(`http://localhost:3100/**,http://localhost:3000/**`) — si el puerto de
desarrollo cambia otra vez, hay que agregarlo aquí también. Si un enlace
real (invitación o recuperación de contraseña) no lleva a ningún lado, o
cae en `/login` sin hacer nada, esto es lo primero a revisar.

## Verificación manual del recorrido completo

1. `pnpm --filter @crono/web run dev`
2. Abrir `http://localhost:3000` — debe redirigir a `/login`.
3. Sin cuenta todavía: crear un usuario de prueba desde el dashboard de
   Supabase (Authentication → Users → Add user) o con
   `supabase.auth.signUp` desde la consola del navegador.
4. Iniciar sesión con ese usuario.
5. Debe redirigir a `/dashboard`, con la lista de organizaciones vacía.
6. Crear una organización desde el formulario — debe aparecer en la lista
   sin recargar la página completa.
