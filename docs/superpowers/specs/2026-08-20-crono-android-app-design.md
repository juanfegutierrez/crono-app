# Crono — Diseño del producto independiente y su app Android

**Fecha:** 2026-08-20
**Estado:** Diseño aprobado en conversación, pendiente de revisión final del usuario antes de pasar a plan de implementación.
**Origen:** Spec técnico "Jornada — Spec del Módulo de Horarios" (18 ago 2026), que documenta el módulo de Horarios ya en producción dentro de Consentimientos/Fénix (la app de la clínica), y una sesión de brainstorming para decidir cómo convertirlo en un producto SaaS independiente, empezando por una app Android.

Ese spec original es **material de referencia para tomar decisiones, no una ruta a seguir al pie de la letra**. Este documento es la ruta real, decidida después de revisarlo.

---

## 1. Contexto: qué existe hoy

Consentimientos/Fénix tiene un módulo de Horarios en `/clinica/horarios` (Next.js + Supabase) que resuelve, para dos empleadas de una clínica, el control de jornada laboral: cuatro marcas diarias (ingreso, salida a almuerzo, regreso, salida), acumulado semanal/quincenal/mensual, y liquidación automática de horas extra.

El corazón del módulo — y lo único verdaderamente valioso para llevarse tal cual — son las reglas de liquidación:

- Domingos no cuentan para la cuota (se pagan aparte como recargo dominical).
- Festivos acreditan el valor fijo del día, sin importar las horas fichadas.
- La cuota mensual se calcula **promediando día a día la jornada legal vigente**, lo que resuelve sin hardcodear el caso de la Ley 2101/2021 (44h → 42h semanales el 15 de julio de 2026, a mitad de mes).
- Horas extra = `max(0, total − cuota) × valor_hora_extra`.
- El cierre mensual es idempotente (upsert por empleada+mes+año) y reutiliza la misma función de cálculo que la vista en vivo, para no duplicar reglas.

El detalle completo de arquitectura, esquema de datos, deuda técnica y opciones consideradas está en el spec original (`spec_app_horarios_independiente_18ago2026.html`, en la raíz del repo).

**Un hueco que el módulo actual nunca tuvo que resolver:** las empleadas de la clínica trabajan de lunes a sábado, en horario diurno — nunca de noche ni domingo. Por eso el motor actual no calcula recargo nocturno ni recargo dominical/festivo, solo excluye los domingos de la cuota y acredita el festivo a su valor fijo. Un cliente de Crono que sí tenga empleados trabajando de noche o fines de semana **liquidaría mal** con ese motor tal cual. Ver §5 (Motor de liquidación ampliado) para el diseño que cierra esto.

## 2. Decisión: la clínica no migra

Las empleadas de la clínica ya usan Fénix a diario. El módulo actual de Horarios se queda como está — no migra al producto nuevo en esta primera etapa. Crono arranca limpio, sin presión de importar datos reales desde el día uno. Se revisará esta decisión más adelante, si el piloto lo justifica.

## 3. Nombre del producto

**Crono.** Se usa para el nombre del repositorio, el `applicationId` de Android, el proyecto de Supabase y los paquetes del monorepo. Es un nombre de trabajo — la marca definitiva (dominio, identidad visual pública) sigue siendo una decisión pendiente que no bloquea nada técnico.

## 4. Estrategia de negocio — por qué esta ruta y no otra

El objetivo no es solo tener una app funcional: es un producto que **se venda mucho, sea económico de construir y operar, seguro, sin publicidad, y se vea muy serio**. Eso empuja decisiones concretas:

### El gancho de venta: la Ley 2101
La bajada de 44 a 42 horas semanales es un problema activo *ahora* para cualquier PYME colombiana sin sistema de control horario — muchas no saben si están liquidando bien. Es urgencia real, no un "nice to have". El cálculo de cuota promediada día a día no es un detalle técnico interno: es la respuesta directa a la pregunta que un dueño de PYME se está haciendo este semestre, y debe ser el mensaje central en cualquier material de venta u onboarding, no un "gestiona tus horarios" genérico.

### Sin pautas → crecimiento por red, no por presupuesto de ads
Sin presupuesto de publicidad, el canal de crecimiento es boca a boca dentro de redes cerradas de empresarios (gremios, contactos directos — los "conocidos que ya preguntaron" que menciona el spec original). Eso favorece un producto que se explica solo en una demo de 5 minutos y que un dueño le pueda recomendar a otro sin que el fundador esté presente. El asistente de configuración inicial (4 preguntas: días laborales, horas semanales, descuento de almuerzo, valor hora extra) debe protegerse de crecer — cada campo nuevo es fricción de venta.

### Seriedad como propiedad técnica, no solo visual
Para un producto que puede ser evidencia en un reclamo laboral, "serio" significa:
- **Sello de tiempo del servidor**, nunca del reloj del dispositivo — un celular con la hora mal puesta no debe poder falsear un registro.
- **Bitácora inmutable** de cambios (antes/después, quién, cuándo) — ya existe en el módulo actual, pasa de detalle a característica principal.
- **Cero SDKs de terceros que toquen datos de RR.HH.** dentro de la app Android: nada de analítica tipo Firebase Analytics, nada de SDKs publicitarios, nada de trackers de marketing. Es una decisión de qué dependencias *no* meter, no un proyecto de cumplimiento — barata de sostener y es justo lo primero que preguntaría un abogado laboralista.

### Precio accesible: compite contra "gratis", no contra software de nómina completo
El comprador no está comparando contra Buk o Aleluya — está comparando contra no tener nada (WhatsApp + Excel). Esto apunta a un precio de entrada muy bajo por empleado activo/mes, con los primeros empleados casi regalados, porque el costo real de adquisición es una conversación informal, no un ciclo de ventas. **Esto es una recomendación, no una decisión cerrada** — el modelo de cobro exacto sigue pendiente (ver §8).

## 5. Arquitectura técnica

**Next.js (App Router) + Supabase, el mismo patrón que ya opera en producción en Fénix.** Se descartaron dos alternativas (Supabase Edge Functions puro, y un microservicio independiente en NestJS/Fastify sobre el VPS) por reconstruir infraestructura que Next.js + Vercel ya resuelve, e introducir tooling nuevo sin necesidad.

- **Backend:** Route Handlers de Next.js sobre un **proyecto Supabase nuevo**, separado del de Fénix, **multiempresa desde el día 1** (no una migración posterior).
- **Motor de liquidación:** paquete TypeScript puro (`packages/domain`), sin Next ni Supabase, importado solo por el backend. Android **nunca calcula nada** — pinta lo que la API ya liquidó. Misma disciplina que ya existe en Fénix ("cálculos en el servidor, presentación en el cliente").
- **App Android:** nativa, **Kotlin + Jetpack Compose**. Cubre **solo el flujo del empleado** (fichar ingreso/almuerzo/salida, ver sus horas y su acumulado). Se descartó cross-platform (Flutter, React Native) porque el usuario decidió priorizar rendimiento y acceso nativo sobre reutilización de código con un eventual iOS futuro.
- **Panel de administrador/empleador:** se queda como **web responsive** (Next.js), igual que hoy en Fénix — calendario, checkpoints, análisis, bitácora se leen mejor en pantalla grande, y ya está resuelto en el módulo actual. Si el piloto muestra demanda real de ver resúmenes desde el celular, la vía barata es agregar una vista de solo lectura dentro de la misma app Android más adelante — no un dashboard nativo completo.

### Por qué app para empleado y web para empleador (y no ambos en la app)
El problema que resuelve el producto es que *el empleado* no ficha de forma confiable — hoy manda una foto o un mensaje de WhatsApp. Ahí gana el celular, porque es lo que trae en el bolsillo todo el día. El empleador necesita ver calendarios, checkpoints y análisis — mejor en una pantalla grande, y ya resuelto como web. La motivación del empleador para registrarse no depende de tener una app: depende de ver el fichaje llegar solo una vez que ya creó su organización e invitó a su equipo.

### Autenticación y flujo Android
Android usa el SDK oficial de Supabase para Kotlin (`supabase-kt`) **solo para login/sesión**. Todo lo demás (marcar jornada, ver resumen del mes) pasa por la API de `apps/web`, autenticada con el JWT de la sesión — nunca lectura/escritura directa a Postgres desde el cliente para datos de negocio. Esto evita que la lógica de liquidación termine duplicada entre RLS y el paquete `domain`, que es exactamente el error que ya costó desfases una vez en el módulo actual.

**Única adición sobre el diseño original:** un fichaje que sale de la app se guarda primero en una cola local (Room/DataStore) y se reintenta al reconectar. No es "modo offline" completo — es no perder el toque de "salgo a almorzar" por un mal momento de señal, porque eso rompería la confianza que es la razón de ser del producto.

### RLS real esta vez
Las políticas de Postgres filtran por `org_id` vía `memberships`. El `service_role` se reserva exclusivamente para jobs de servidor. En el módulo actual las políticas RLS existen pero quedan cortocircuitadas porque todo pasa por `service_role` — es el hallazgo de mayor riesgo del spec original y no se repite aquí.

### Motor de liquidación ampliado: recargo nocturno, dominical y festivo

El motor de la clínica nunca calculó recargo nocturno ni dominical/festivo porque nunca los necesitó (§1). Para Crono, que sí va a tener clientes con turnos nocturnos y trabajo de fin de semana, el motor de dominio (`packages/domain`) tiene que partir **cada jornada** en bandas — diurno/nocturno, ordinario/dominical-festivo — usando las marcas reales de entrada y salida que ya se capturan, y liquidar cada banda por separado (no un solo número mezclado, para mantener la trazabilidad que ya es diferencial del producto):

- Recargo nocturno (hora ordinaria en horario nocturno)
- Recargo dominical/festivo (hora ordinaria trabajada en domingo o festivo)
- Recargo nocturno dominical/festivo (la combinación de ambos)
- Hora extra diurna, hora extra nocturna
- Hora extra dominical/festiva diurna, hora extra dominical/festiva nocturna

**Hallazgo clave de diseño:** estos porcentajes son ley nacional colombiana, no una configuración por empresa — a diferencia de `valor_hora_extra` (que sí varía por organización, porque depende del salario pactado), el recargo nocturno o dominical es el mismo para cualquier empresa del país. Por eso viven en una tabla **global versionada por fecha**, igual patrón que `holidays`, y no en `work_policies` de cada organización. Consecuencia práctica: el asistente de configuración inicial no le pregunta esto a nadie — se carga solo, lo que reduce fricción de registro (ver §4, "se explica solo en 5 minutos").

```
labor_rates        país · vigente_desde · vigente_hasta
                   hora_nocturna_inicio · hora_nocturna_fin
                   recargo_nocturno_pct · extra_diurna_pct · extra_nocturna_pct
                   recargo_dominical_festivo_pct
                   extra_dominical_diurna_pct · extra_dominical_nocturna_pct
                   recargo_nocturno_dominical_pct
                   horas_semana_legal
```

Se verificó la normativa vigente (Ley 2466 de 2025, que reforma los artículos 160, 161 y 168 del CST) en vez de asumir cifras de memoria, dado que es dinero real. Valores confirmados para agosto de 2026:

| Concepto | % sobre hora ordinaria | Vigente desde |
|---|---|---|
| Jornada nocturna (definición) | 7:00 p.m. – 6:00 a.m. | 25 dic 2025 (antes 9:00 p.m. – 6:00 a.m.) |
| Recargo nocturno | 35% | Sin cambio con la reforma |
| Hora extra diurna | 25% | Sin cambio |
| Hora extra nocturna | 75% | Sin cambio |
| Recargo dominical/festivo | 90% | 1 jul 2026 (sube a 100% el 1 jul 2027) |
| Extra dominical/festiva diurna | 115% (25%+90%) | 1 jul 2026 |
| Extra dominical/festiva nocturna | 165% (75%+90%) | 1 jul 2026 |
| Recargo nocturno dominical/festivo (ordinaria, no extra) | 125% (35%+90%, derivado — no encontré cita explícita de esta combinación puntual) | 1 jul 2026 |

`labor_rates` se siembra con la línea histórica completa (pre-2017, 2017–dic2025, dic2025–jun2026, jul2026–jun2027, jul2027+) para que el cierre de meses o periodos antiguos siga liquidando con la tasa que aplicaba en su momento — mismo criterio que ya usa el motor actual para la jornada de 44 a 42 horas.

**Antes de lanzar con el primer cliente que tenga turnos nocturnos o de fin de semana:** verificar esta tabla contra el texto oficial en el Gestor Normativo de Función Pública (`funcionpublica.gov.co/eva/gestornormativo`, Ley 2466 de 2025) o con un contador/abogado laboralista. Las fuentes usadas aquí son de portales contables y jurídicos, no el texto de ley directamente, y el renglón derivado (recargo nocturno dominical/festivo) no tiene cita explícita encontrada.

### Modelo de datos
Se lleva el esquema ya diseñado en el spec original, con un ajuste: los porcentajes de recargo salen de `work_policies` y pasan a la tabla global `labor_rates` de arriba.

```
organizations      id · nombre · nit · país · zona_horaria · plan · estado
memberships        user_id · org_id · rol (owner|admin|empleado) · empleado_id
employees          id · org_id · nombre · documento · email · centro_costo
                   fecha_ingreso · fecha_retiro · activo
work_policies      id · org_id · vigente_desde · vigente_hasta
                   dias_semana · cuota_mensual · descuento_almuerzo
                   regla_domingo · regla_festivo · valor_hora_extra
time_entries       id · org_id · employee_id · fecha · marcas[] · horas
                   origen (web|movil|import) · estado (borrador|enviado|aprobado)
periods            org_id · mes · anio · estado (abierto|cerrado) · cerrado_por
period_summaries   org_id · employee_id · periodo · totales · extras
                   recargo_nocturno · recargo_dominical · valor
audit_log          org_id · entidad · antes · despues · actor · timestamp
holidays           país · fecha · nombre        (global, no por organización)
labor_rates        país · vigente_desde/hasta · recargos y jornada legal (ver arriba, global)
subscriptions      org_id · plan · asientos · estado · proveedor_pago
```

`subscriptions` se crea pero queda dormida — el modelo de cobro es una decisión pendiente (§8) y no bloquea el resto.

### Estructura de carpetas

```
crono-app/
├── apps/
│   ├── web/              Next.js: API (Route Handlers) + dashboard admin/empleador
│   └── android/           Proyecto Gradle/Kotlin — Jetpack Compose, cliente empleado
├── packages/
│   └── domain/            TS puro: cuota promediada, festivos, extras, cierre (F0)
├── supabase/
│   ├── migrations/        Esquema versionado (organizations, memberships, employees...)
│   └── seed/               Festivos Colombia, datos de prueba
├── docs/
│   └── superpowers/specs/ Este documento y los que sigan
├── pnpm-workspace.yaml
└── turbo.json
```

`apps/android` no participa del workspace de pnpm — es un proyecto Gradle independiente que vive en el mismo repositorio git, y se abre con Android Studio apuntando a esa carpeta.

### Testing
`packages/domain` con pruebas unitarias sobre los casos reales ya identificados en el spec original (julio 2026 partido, festivo en domingo, almuerzo incompleto, mes bisiesto) **más** los casos nuevos del motor de recargos: turno que cruza la frontera diurno/nocturno (ej. 18:00–22:00), turno completo nocturno, jornada en domingo, jornada en festivo que además cae de noche, y hora extra dominical nocturna (el caso más compuesto: extra + nocturno + dominical a la vez). La API se prueba contra Supabase local (CLI). Android con pruebas de ViewModel + Compose UI en el flujo de fichaje.

## 6. Alcance de esta primera etapa

Cubre el equivalente a F0 (núcleo de dominio) + F1 (esqueleto multiempresa) + F2 (fichaje y aprobación) del spec original — hasta el punto de "producto usable por una empresa real". **El motor de recargos nocturno/dominical/festivo de la sección anterior es parte de F0, no un extra posterior** — es corrección básica de nómina, no una característica que se pueda diferir hasta que un cliente se queje.

**Ajuste de secuencia sobre el spec original:** en vez de terminar F1 completo antes de tocar F2, se prioriza un **recorrido vertical mínimo** ("esqueleto caminante") lo antes posible: crear organización → invitar un empleado → el empleado ficha desde Android → el administrador ve el resumen liquidado en la web — aunque al principio falten checkpoints, análisis IA o edición fina. Esto da algo demostrable en semanas, no en mes y medio, y es lo que se necesita para mostrarle el producto a los contactos que ya preguntaron, antes de seguir construyendo. El resto de F1/F2 (aprobación, bitácora completa, invitaciones pulidas) se completa alrededor de ese esqueleto.

## 7. Explícitamente fuera de alcance por ahora

- Exportación PDF / Excel / CSV.
- Cobro y suscripciones (la tabla existe, la lógica no).
- Sitio público con precios y documentos legales.
- Análisis en lenguaje natural (IA) dentro de la app — sigue solo en el módulo actual de Fénix como referencia.
- PWA instalable, geocerca, integración con nómina, iOS.

Todo esto se retoma cuando haya piloto y datos reales que lo justifiquen — no se construye por corazonada, siguiendo el mismo criterio que ya proponía el spec original para su fase F5.

## 8. Decisiones que siguen abiertas

Heredadas del spec original, sin resolver aún, y que no bloquean el trabajo de esta etapa:

1. **Alcance geográfico** — ¿solo Colombia al principio, o el modelo de reglas nace preparado para otros países? La tabla `labor_rates` ya nace con `país` como llave, así que abrir a otro país es agregar filas, no rediseñar.
2. **Modelo de cobro exacto** — ver recomendación de precio accesible en §4; falta decidir el número.
3. **Marca y dominio definitivos** — "Crono" es nombre de trabajo.
4. **Rigor del ciclo de aprobación** — cuánta ceremonia (borrador→enviado→aprobado→cerrado) desde el arranque vs. ir agregando fricción con el tiempo.
5. **El análisis con IA** — si se reintroduce como diferenciador de un plan superior más adelante.
6. ~~**Verificación legal de `labor_rates`**~~ — **Resuelto 2026-08-25.** Se confirmó contra el texto oficial en el Gestor Normativo de Función Pública (`funcionpublica.gov.co/eva/gestornormativo/norma.php?i=260676`): la jornada nocturna 7:00pm-6:00am rige desde el 25 dic 2025 (art. 10, seis meses tras la sanción del 25 jun 2025) y el recargo dominical/festivo sube 75%→80% (1 jul 2025)→90% (1 jul 2026)→100% (1 jul 2027) (art. 14) — coincide exactamente con lo ya codificado en `packages/domain/src/labor-rates.ts`. La ley no fija un solo número para los recargos combinados (nocturno+dominical, extra+dominical); el código los suma por separado sobre la hora ordinaria, la interpretación estándar de la doctrina cuando coinciden dos condiciones — esto se documenta en el comentario del archivo, no es un vacío de la verificación. Ya no bloquea vender a un cliente con turnos nocturnos o de fin de semana.

## 9. Próximo paso

Con este diseño aprobado, el siguiente paso es invocar la skill `writing-plans` para generar el plan de implementación detallado (fase por fase, empezando por el "esqueleto caminante" de §6).
