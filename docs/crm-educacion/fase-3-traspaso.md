# Fase 3: mali-whatsapp avisa cada llegada (traspaso)

Escrito el 2026-12-12 para continuar el trabajo con otro agente (Codex). La propuesta aprobada está en
[propuesta-origen-leads.md](propuesta-origen-leads.md): léela antes de empezar. Este archivo dice qué falta y dónde está el código.

## Estado al 2026-12-13

| Fase | Estado |
| --- | --- |
| 1. Acordar el catálogo | Terminada |
| 2. ONE ordena la captación | Publicada en producción el 13 de diciembre de 2026 (commit `534e204`); 8.835 ciclos clasificados |
| **3. mali-whatsapp avisa cada llegada** | **Hecha, revisada y probada en local; sin commitear ni publicar.** Producción sigue en la fase 2 |
| **4. Traer los 18.290 históricos** | **Hecha y probada en local; sin commitear ni publicar** (ver «Fase 4») |
| 5. mali-whatsapp deja de ser dueño del ciclo | En construcción en local; se publica un día después de las fases 3 y 4 |

Objetivo de la fase 3: desde que se publica, **ningún lead nuevo queda solo en mali-whatsapp**. Cada llegada que mali-whatsapp
registra crea o une un ciclo en ONE, con su captación (Fuente, Medio, Campaña, Detalle).

Listo cuando: durante un día (decisión de Luis, 13 de diciembre), cada ciclo nuevo de mali-whatsapp tiene su ciclo en ONE (comparar
`education_lead_cycles` nuevos de mali-whatsapp contra `EducacionOpportunity.waCycleId` en ONE).

Fuera de esta fase: el panel corto junto al chat, retirar la asignación de mali-whatsapp, el arbitraje de etapas y las filas
leídas al vuelo (todo eso es la fase 5); traer los ciclos históricos (fase 4).

## Repos

- MALI ONE: `C:\Users\LUIS GUSTAVO\Documents\PROYECTOS WEB\MALI-ONE` (NestJS + Prisma en `apps/api`, React en `apps/web`).
- mali-whatsapp: `C:\Users\LUIS GUSTAVO\Documents\PROYECTOS ANGULAR\mali-whatsapp` (NestJS + Prisma en `api`).

Los dos se publican juntos desde esta fase.

## Lo que ya existe y se reutiliza

### Vía de eventos mali-whatsapp → ONE (ya funciona en producción)

- mali-whatsapp: `api/src/leads/mali-one-channel-event.service.ts`. `enqueue({ eventId, eventType, occurredAt, payload })`
  escribe en la tabla `commercial_channel_outbox` (idempotente por `event_id`) y `drain()` la envía a ONE con reintentos.
  Hoy envía `education.cycle.insert/update` (desde un trigger de Postgres), `wa.message.*`, `meta.leadgen` y `tiktok.leadgen`.
- ONE: `POST /api/crm-educacion/internal/channel-events` en `apps/api/src/modules/crm-educacion/crm-educacion-internal.controller.ts`.
  Guarda el evento (`EducacionChannelEventService.ingest`, deduplica por `eventId`) y lo aplica en
  `educacion-channel-apply.service.ts` → `applyOne()`, un `switch` por `eventType`.

### Dónde nace cada llegada en mali-whatsapp

`api/src/leads/education-lead-workflow.service.ts` → `recordEntry()` (privado). Lo llaman:

- `recordOrigin(originId)`: formularios, botón web, ficha web, importación (`contact_origins`).
- `recordInbound({...conversationId, messageId...})`: un mensaje entrante.

`recordEntry` crea la fila de `education_lead_entries` (`channel`, `source_key`, `source_label`, `event_key`, `occurred_at`)
y el ciclo de mali-whatsapp si corresponde. **Ese es el único punto donde hay que encolar el evento nuevo.**

### Alta de ciclos en ONE

`apps/api/src/modules/crm-educacion/educacion-intake.service.ts` → `ingestCapture(input: IntakeCaptureInput)`:

- Idempotente por `(sourceChannel, externalId)` en `EducacionCapture`.
- Reconoce a la persona por señales (`resolvePersonBySignals`: teléfono, correo, DNI, `waUserId`, `waUsername`, `waContactId`).
- Une o crea el ciclo con la regla de la propuesta: si la persona tiene un ciclo **abierto** de la misma categoría
  (y el mismo curso, si viene), se une; si no, se crea uno nuevo.
- Acepta `waCycleId` y `waContactId` para dejar el ciclo de ONE enlazado al de mali-whatsapp.
- Al terminar llama a `EducacionCaptacionService.fillOne()`, que clasifica la captación.

### Clasificación de la captación (fase 2)

`apps/api/src/modules/crm-educacion/educacion-captacion.ts`:

- `classifyWaChannel(channel, sourceLabel, links)` ya traduce el `channel` de `education_lead_entries`
  (`meta_lead_form`, `meta_ctwa`, `tiktok`, `widget`, `web_button`, `mali_one_link`, `import`, `other`, otro → mensaje directo)
  a Fuente y Medio.
- `classifyOpportunity()` con `channel = 'wa_mirror'` lee `payload.channel` y `payload.source_label`. **Por eso el evento nuevo
  debe entrar a `ingestCapture` con `sourceChannel: 'wa_mirror'` y el payload con esos dos campos**, y la clasificación
  de la fase 2 funciona sin cambios.

### Reconocimiento de enlaces creados en ONE

Hoy vive en mali-whatsapp: `api/src/leads/mali-one-link-match.util.ts` (`matchMaliOneWhatsappLink`, `extractWhatsappRefSlug`,
`normalizeWhatsappText`) con el catálogo que baja `mali-one-links-catalog.service.ts` de ONE
(`apps/api/src/modules/links/links-internal.controller.ts`). La propuesta pide que lo haga ONE.

### Copia de la ficha web a mali-whatsapp (se retira)

ONE: `apps/api/src/modules/crm/whatsapp-crm-client.service.ts` → `syncEducacionLead` / `syncEducacionLeadAsync`,
llamado desde `apps/api/src/modules/widgets/educacion/educacion-leads.service.ts` (líneas ~133 y ~147).

## Trabajo de la fase 3

### En mali-whatsapp

1. En `recordEntry`, después de crear la fila de `education_lead_entries` (fuera de la transacción, igual que
   `linkOneOpportunity`), encolar con `MaliOneChannelEventService.enqueue`:
   - `eventType`: `education.lead.arrival`
   - `eventId`: `wa-entry-${area}-${event_key}`. Es estable, así un reintento no duplica.
   - `occurredAt`: `occurred_at` de la llegada.
   - `payload` (snake_case, como el resto de eventos):

     | Campo | De dónde sale |
     | --- | --- |
     | `area`, `program_id` | la llegada |
     | `category` | `ca` / `ep` según el área o programa (ver cómo lo resuelve hoy `linkOneOpportunity`) |
     | `channel`, `source_key`, `source_label` | `education_lead_entries` tal cual, sin traducir |
     | `event_key` | `education_lead_entries.event_key` |
     | `wa_cycle_id` | el ciclo de mali-whatsapp al que quedó unida la llegada (puede ser nulo) |
     | `wa_contact_id`, `conversation_id` | contacto y conversación |
     | `phone`, `email`, `document_id`, `wa_user_id`, `wa_username`, `name`, `last_name` | el contacto |
     | `first_message_text` | texto del primer mensaje entrante de la conversación, si lo hay (para reconocer enlaces) |
     | `form_name`, `ad_headline`, `ad_id`, `campaign` | lo que traiga el origen (formulario, anuncio), sin agrupar |

2. Encolar también cuando `recordEntry` clasifica la llegada como duplicada. Para la propuesta es una llegada nueva del mismo
   ciclo, y ONE la deduplica por su cuenta.
3. No borrar todavía el reconocimiento de enlaces de mali-whatsapp ni su asignación: se retiran en la fase 5.

### En ONE

1. En `educacion-channel-apply.service.ts`, agregar `case 'education.lead.arrival'` que llame a `ingestCapture` con:
   - `sourceChannel: 'wa_mirror'` y `externalId: \`${area}:${event_key}\``
   - las señales de contacto, `waCycleId`, `waContactId` y `category`
   - `payload`: el payload completo, que incluye `channel` y `source_label` para `classifyOpportunity`.
2. Mover el reconocimiento de enlaces a ONE: portar `mali-one-link-match.util.ts` a `crm-educacion` con su test y aplicarlo a
   `first_message_text`. Si hay coincidencia, la llegada es `channel = 'mali_one_link'` con la etiqueta del enlace. La etiqueta
   `redireccionamiento` no capta: une la conversación al ciclo que la persona ya tenga y solo crea uno, con Fuente «Sin dato»,
   si no tiene ninguno.
3. Llenar los campos de la llegada en `EducacionCapture`: `system = 'mali_whatsapp'`, `sourceSlug`, `medium`, `campaign`,
   `detail` y `arrivedAt`. Revisar si `fillOne` ya lo hace para `wa_mirror`.
4. Registrar la conversación en `EducacionConversation` (canal WhatsApp, sistema mali-whatsapp, `conversation_id`).
5. Dejar de copiar la ficha web: quitar las llamadas a `syncEducacionLead*` en `educacion-leads.service.ts`. Si hace falta el
   mensaje de bienvenida por WhatsApp, ONE se lo pide a mali-whatsapp y esa conversación queda enlazada al ciclo. Confirmar
   con Luis antes de quitar la bienvenida si hoy depende de esa copia.
6. Opcional en esta fase (la propuesta lo pide): reconocer también los enlaces en el primer mensaje de las conversaciones de
   Prospectia (`prospectia/prospectia-ingest.service.ts`).

### Qué se hizo (12 de diciembre de 2026, solo en local)

- mali-whatsapp: `recordEntry` → `enqueueArrival` encola el evento; lo arma `api/src/leads/education-arrival-event.util.ts`
  (con su spec). Además del payload previsto, lleva `classification`, `course` (`curso` del origen), `stage_slug` y
  `assigned_email` del ciclo de mali-whatsapp.
- ONE: `applyWaArrival` en `educacion-channel-apply.service.ts`.
  - Si un ciclo de ONE ya tiene ese `waCycleId`, la llegada se agrega a ese ciclo.
  - Si no, `ingestCapture` (`wa_mirror`) crea o une el ciclo, sin rotación: hasta la fase 5 asigna mali-whatsapp.
  - Luego guarda `waCycleId` y adopta etapa y asesor con `applyWaCycleStage`. Si el ciclo unido ya tenía otro `waCycleId`,
    conserva el primero y marca «Requiere revisión».
- Enlaces: `matchWhatsappLink` en `apps/api/src/modules/links/whatsapp-ref.util.ts`, sobre `first_message_text`, cuando
  mali-whatsapp no lo reconoció. El `ref:slug` exacto toma la Fuente y la Campaña de ese enlace.
- Captación: la fecha de la llegada es `occurred_at` de mali-whatsapp. Detalle = formulario · titular · anuncio.
  Campaña = la del enlace o `utm_campaign`.
- Decisiones de Luis: la copia de la ficha web a mali-whatsapp se mantiene hasta la fase 5; mali-whatsapp no guarda el id de
  ONE por ahora.

Ajustes de la revisión (13 de diciembre):
- La llegada se encola dentro de la transacción de `recordEntry`; el outbox la envía tras el commit (LISTEN y cada 30 s).
- `meta.leadgen` y `tiktok.leadgen` se omiten si la llegada del mismo formulario ya está en la cola (`originId`). Así no hay
  rotación de asesor ni ciclo doble.
- `ingestCapture` une por `waCycleId` con el mismo bloqueo que `linkCycle`. `redireccionamiento` se une al ciclo abierto.
- Migración `20261213110000_educacion_whatsapp_conversation`: el chat se guarda por `conversation_id`. Las 147 referencias
  viejas (id de ciclo) pasan a `mali_whatsapp_cycle`; no se borra nada.

Ajustes de la revisión en pantalla (13 de diciembre):
- La ficha se quedaba en blanco al abrir un ciclo con llegadas (`Cannot access 'ue' before initialization`): la línea de
  tiempo usaba el catálogo de captación antes de declararlo en `crm-educacion-cola-panel.tsx`. **Este error ya está en
  producción (fase 2)**; el arreglo sale con este despliegue.
- Un ciclo migrado toma la última interacción real de mali-whatsapp (`wa_last_interaction_at`), no la hora de la migración;
  si no, todos los migrados aparecían arriba en «Último contacto: reciente».
- El historial muestra «Migración» como sistema en los cierres y ventas de la migración.
- La migración cerraba a los 30 días a todos; ahora usa el plazo de cada categoría (60 en Extensión profesional). En local se
  reabrieron con SQL los 2.204 de EP que se habían cerrado antes de tiempo; en producción no hace falta.

Pedidos de Luis antes de publicar (13 de diciembre):
- Pendientes = Por contactar, más los no leídos y las observaciones para hoy de cualquier etapa (sale «Promesa de compra»).
- En la cola, la categoría está dentro de «Filtros» y los contadores la siguen. Se quitó «Registrar lead» (y su diálogo):
  ya existe «Añadir lead».
- «Abrir WhatsApp» ya no abre Prospectia cuando el ciclo no tiene chat de WhatsApp; Prospectia tiene su propio botón.

### Preguntas abiertas (resueltas el 12 de diciembre, ver «Qué se hizo»)

- ¿mali-whatsapp debe guardar el id del ciclo de ONE que devuelve el evento? La propuesta dice que sí. El outbox hoy descarta la
  respuesta; la forma más simple es leer `apply` en la respuesta de `channel-events` dentro de `drain()`.
- Si ONE responde con un ciclo distinto del que mali-whatsapp tiene enlazado, ¿cuál gana? Hasta la fase 5, el de mali-whatsapp
  sigue siendo el que asigna.

## Fase 4: traer los históricos (13 de diciembre, solo en local)

Mismo evento que la fase 3, sin otro camino de código.

- mali-whatsapp: `POST /api/crm/education/one-arrivals/backfill?after=&limit=&apply=1`, con el token de servicio CRM. Sin
  `apply=1` solo cuenta `remaining` y `outbox_pending`. Reenvía cada llegada (`education_lead_entries`) en orden de id. El
  evento lleva además el estado del ciclo: `wa_last_interaction_at`, `wa_closed_at`, `wa_close_reason`.
- Se corre por tandas de 500 y cada tanda espera a que el outbox quede vacío. Así un lead en vivo espera como mucho una tanda.
  El script del loop está en «Cómo publicar la fase 4».
- ONE (`historicalClose` en `educacion-captacion.ts`). Solo al **crear** el ciclo, y solo si la llegada tiene más días que el plazo de inactividad de su categoría
  (60 en Extensión profesional, 30 en el resto; los mismos del cierre automático):
  - cerrado en mali-whatsapp → entra cerrado. «Perdido» pasa a «No interesado»; lo demás, a «Inactividad», con el motivo en
    la nota, por ejemplo «Cerrado en mali-whatsapp: vencido (migración)»;
  - abierto sin actividad por ese plazo o más → «Inactividad», nota «74 días sin actividad (migración)»;
  - el resto entra abierto, con el asesor y la etapa de mali-whatsapp.
- El cierre de la migración queda solo en ONE: borra su fila de `EducacionWaStageSync` y no cierra el ciclo en mali-whatsapp.
- Si la persona vuelve a escribir, la llegada en vivo cae en el mismo `waCycleId` y ONE reabre el ciclo con la etapa abierta de
  mali-whatsapp y «primer contacto».
- La nota y el origen del cierre quedan en `EducacionCrmActivity` (canal `stage`, `externalSystem` `migracion_inactividad` o
  `migracion_wa_cerrado`), porque el trigger de historial los quita del ciclo.
- Decisión de Luis (13 de diciembre): «Inactividad» es solo para quien nunca compró.
  - Un ciclo en «Venta exitosa» o «Pago reportado» en mali-whatsapp entra abierto en «Pago reportado»: Venta exitosa solo la
    fija Caja.
  - Le queda la nota «Venta o pago reportado en mali-whatsapp; falta que Caja confirme el pago (migración)».
  - No vuelve a mali-whatsapp: allá sigue en venta.
  - Regla en `waReportedSale` (`educacion-captacion.ts`).
  - En producción son 49 ventas y 27 pagos reportados.
  - Si la venta se une a un ciclo abierto de ONE que ya existía, ese ciclo también pasa a «Pago reportado» (decisión de
    Luis). Uno cerrado, o ya en pago, no se toca. En local fueron 2 ciclos de Prospectia; el cambio también se sincroniza a
    Prospectia, como cualquier cambio de etapa en ONE.

### Cómo publicar la fase 4

Fases 3 y 4 salen juntas. Primero ONE (trae la migración `20261213110000`), después mali-whatsapp. Si sale mali-whatsapp
antes, el ONE viejo marca las llegadas como procesadas sin aplicarlas.

Luego, en el servidor, el loop por tandas (unos 500 por minuto; ~28.000 llegadas ≈ 1 hora). Se puede cortar y retomar
pasando el último `after`:

```bash
cd ~/mali-whatsapp && TOKEN=$(grep '^CRM_SERVICE_TOKEN=' .env | cut -d= -f2- | tr -d '"')
URL=http://localhost:4000/api/crm/education/one-arrivals/backfill; after=${AFTER:-0}
while :; do
  r=$(curl -sf -X POST -H "X-Crm-Service-Token: $TOKEN" "$URL?after=$after")
  p=$(echo "$r" | grep -o '"outbox_pending":[0-9]*' | cut -d: -f2); q=$(echo "$r" | grep -o '"remaining":[0-9]*' | cut -d: -f2)
  [ "$q" = 0 ] && [ "$p" = 0 ] && { echo listo; break; }
  if [ "$p" != 0 ] || [ "$q" = 0 ]; then sleep 5; continue; fi
  r=$(curl -sf -X POST -H "X-Crm-Service-Token: $TOKEN" "$URL?after=$after&limit=500&apply=1")
  after=$(echo "$r" | grep -o '"next_after":[0-9]*' | cut -d: -f2); echo "$(date +%T) after=$after"
done
```

Control: `education_lead_cycles` de mali-whatsapp = ciclos de ONE con `waCycleId` distinto + los que quedaron en «Requiere
revisión»; ningún evento `education.lead.arrival` sin aplicar ni con error.

Prueba local completa (13 de diciembre). Se enviaron 28.361 llegadas en 55 minutos, sin errores ni eventos sin aplicar.
De los 20.384 ciclos de mali-whatsapp:
- 20.341 tienen su ciclo en ONE.
- 36 se unieron a un ciclo abierto de ONE (Prospectia o ficha web) que ya tenía otro ciclo de mali-whatsapp. Quedaron en
  «Requiere revisión», con todas sus llegadas guardadas.
- 7 no tienen ninguna llegada en mali-whatsapp (creados el 18 de noviembre: 6 vendidos y 1 abierto) y no se envían.
  Producción tiene los mismos 7.

En ONE, los ciclos que vienen de mali-whatsapp quedaron así:

| Cómo quedaron | Ciclos |
| --- | --- |
| Abiertos | 4.601 (incluye 49 en «Pago reportado») |
| Cerrados por inactividad (migración) | 13.332 |
| Cerrados porque ya estaban cerrados en mali-whatsapp | 1.305 |
| Cerrados por la etapa de mali-whatsapp | 8 |

Ningún cierre de la migración se copió a mali-whatsapp, y no quedó ningún ciclo sin captación.

Producción (lectura del 13 de diciembre): 21.253 ciclos, 29.645 llegadas, unas 1 h de envío.

## Cómo probar (en local, nunca en producción)

- ONE, en `apps/api`: `npm run test:crm-educacion` y `npm run test:crm-educacion:integration`. Agregar el test nuevo a la lista
  del script `test:crm-educacion` en `apps/api/package.json`.
- mali-whatsapp, en `api`: `npm test` (Jest, archivos `*.spec.ts`). Ya existen `mali-one-channel-event.service.spec.ts` y
  `education-lead-workflow.spec.ts` como modelo.
- Prueba de punta a punta en local: levantar los dos servicios, simular una llegada en mali-whatsapp y comprobar en ONE el ciclo
  con su captación correcta, el `waCycleId` enlazado y que reenviar el mismo evento no duplica.
- Para cada tipo de la tabla «Mapeo de lo que existe» de la propuesta, comprobar Fuente y Medio.
