# apps/web

App Next.js de Crono. Consume `packages/domain` (motor de liquidación) y el
proyecto Supabase `crono` (ref `ibpmvipsnvjttjbxfklm`) — esquema y RLS ya
aplicados desde `supabase/migrations`.

## Desarrollo local

Necesita `apps/web/.env.local` con las credenciales del proyecto real (ver
`docs/superpowers/plans/2026-08-21-apps-web-auth-organizaciones.md`, Task 1
Step 3 — no se versiona).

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
