# CRM Educación: técnico, integraciones y operación

Cómo está construido, cómo se publica y cómo se prueba. Las reglas están en [negocio.md](negocio.md); el estado y los pendientes,
en [../crm-educacion.md](../crm-educacion.md). Une los traspasos de fases 3 a 5, el de sincronización de etapas, las notas de
implementación local, el cutover y el inventario de consumidores.

## 1. Repos

| Sistema | Ruta local | Rama | Pila |
| --- | --- | --- | --- |
| MALI ONE | `C:\Users\LUIS GUSTAVO\Documents\PROYECTOS WEB\MALI-ONE` | `main` | pnpm; `apps/api` NestJS + Prisma, `apps/web` React |
| mali-whatsapp | `C:\Users\LUIS GUSTAVO\Documents\PROYECTOS ANGULAR\mali-whatsapp` | `migrate/v2` | npm workspaces; `api` NestJS + Prisma, `web` React |

Reglas del dueño: no hacer commit, push ni PR; probar en local; en producción solo lecturas salvo pedido explícito; no copiar
secretos de producción a la máquina local.

## 2. Dónde está el código

**ONE** (`apps/api/src/modules/crm-educacion/`):

| Archivo | Qué hace |
| --- | --- |
| `crm-educacion.controller.ts` | API de la pantalla (`/api/crm-educacion/*`) |
| `crm-educacion-internal.controller.ts` | API de servicio para mali-whatsapp (`/internal/*`, token `x-crm-educacion-service-token`) |
| `educacion-intake.service.ts` | `ingestCapture`: alta idempotente de llegadas; reconoce a la persona y crea o une el ciclo |
| `educacion-person-identity.ts` | `resolvePersonBySignals`: teléfono, correo, DNI, `waUserId`, `waUsername`, `waContactId` |
| `educacion-captacion.ts` / `.service.ts` | Clasifica Fuente, Medio, Campaña y Detalle; cierre histórico de la migración (`historicalClose`, `waReportedSale`) |
| `educacion-channel-event.service.ts` / `educacion-channel-apply.service.ts` | Guarda y aplica los eventos de mali-whatsapp (`applyOne`, `applyWaArrival`, `applyWaCycleStage`) |
| `educacion-cycle.service.ts` | Cola, ficha, asignación, reparto (`distributeUnassigned`), resumen para mali-whatsapp (`summaryForWaCycle`). Solo lista ciclos de ONE; de mali-whatsapp lee el «no leído» |
| `educacion-stages.ts` | Catálogo de 10 etapas, normalización de slugs viejos, plazos de inactividad |
| `educacion-touch.ts` | `recordTouch` / `recordReply`: toques, 8.º intento, reinicio |
| `educacion-shift.service.ts` | Cierres automáticos (`applyAutoCloses`) cada 10 min; el reparto por turnos está apagado |
| `educacion-advisor.ts` | `adoptAdvisor`: propagación del asesor entre sistemas |
| `educacion-wa-stage-sync.service.ts` / `educacion-wa-queue.service.ts` | Etapa y asesor de ONE hacia mali-whatsapp; vinculación en cascada |
| `educacion-payment-flow.service.ts` | Reportar pago, depósito compartido, confirmar y observar en Caja |
| `educacion-sale-data.ts` | Datos mínimos para reportar un pago |
| `educacion-family.service.ts` | Familia y participantes |
| `educacion-lead-entry.service.ts` | Añadir lead por teléfono e importar plantilla |
| `educacion-access.ts` | Roles (`EDUCACION_ROLES_ACTIVE = false`, `isEducacionCoordinator`) |
| `educacion-live.service.ts`, `educacion-sync-listener.service.ts`, `pg-listen.ts` | Avisos en vivo (pg_notify → SSE y colas) |
| `prospectia/` | Importación, webhook, etapa hacia Prospectia, mapeo de atributos |
| `anura/` | Webhook e importación de llamadas |
| `../links/whatsapp-ref.util.ts` | `matchWhatsappLink`: reconoce enlaces de ONE en el primer mensaje |
| `../widgets/educacion/educacion-leads.service.ts` | Ficha web; hoy aún copia a mali-whatsapp (`syncEducacionLead*`) |

Web: `apps/web/src/pages/crm-educacion-page.tsx`, `crm-educacion-cola-panel.tsx` (cola y ficha), `crm-educacion-caja-panel.tsx`,
`crm-educacion-family-panel.tsx`. Ruta `/admin/crm-educacion` (`?ciclo=<id>` abre una ficha).

**mali-whatsapp** (`api/src/leads/`):

| Archivo | Qué hace |
| --- | --- |
| `education-lead-workflow.service.ts` | `recordEntry`: cada llegada; encola `education.lead.arrival` en la misma transacción |
| `education-arrival-event.util.ts` | Arma el payload de la llegada |
| `mali-one-channel-event.service.ts` | Outbox `commercial_channel_outbox` → ONE (LISTEN + vuelta cada 30 s) |
| `mali-one-link-match.util.ts`, `mali-one-links-catalog.service.ts` | Reconocimiento de enlaces propio (se retira; ONE ya lo hace) |
| `maintenance-queue.processor.ts` | `expireDueCycles` apagado (fase 5) |

Bloque «En MALI ONE» del chat: `GET leads/one/cycle` (`cycleSummary`) y `web/.../ConversationsInboxPage.tsx` (`ProfileBlock`).
Permisos: `role-permissions.ts` (supervisor sin `conversations.assign`). Documentación propia: `docs/LEADS.md`.

## 3. Datos (Prisma de ONE)

| Modelo | Qué guarda |
| --- | --- |
| `EducacionPerson`, `EducacionPersonChannelRef`, `EducacionFamilyChange` | Persona, referencias de canal, cambios de familia |
| `EducacionOpportunity` | El ciclo: etapa, asesor, `assignedAt`, toques, cierre, captación copiada (`captureSourceSlug`, `captureMedium`, `captureCampaign`), `waCycleId`, `prospectiaConversationId` |
| `EducacionCapture` | Cada llegada: sistema, id original, Fuente, Medio, Campaña, Detalle, `arrivedAt`. Única por `(sourceChannel, externalId)` |
| `EducacionLeadSource` | Lista editable de Fuentes |
| `EducacionConversation` | Enlaces a chats y llamadas. Única por `(opportunityId, system, externalId)` |
| `EducacionCrmActivity` | Historial: gestiones, cambios de etapa (`externalSystem`), llamadas de Anura, observaciones |
| `EducacionSale`, `EducacionSaleItem`, `EducacionPaymentApplication` | Venta, lo vendido y cada aplicación de Caja (`billingStatus`, `enrollmentRef` aún sin uso) |
| `EducacionPaymentPool`, `EducacionPaymentAllocation` | Depósitos compartidos |
| `EducacionChannelEvent` | Eventos recibidos de mali-whatsapp (deduplicados por `eventId`) |
| `EducacionWaStageSync`, `EducacionProspectiaStageSync` | Colas de etapa y asesor hacia mali-whatsapp y Prospectia |
| `EducacionPersonMatchReview` | Decisiones de «Vínculos por revisar» |
| `EducacionProspectiaCursor` | Marca de la importación incremental |
| `EducacionLead` | Fichas web recibidas (widget) |
| `EducacionAdvisorShift`, `EducacionAdvisorPresence`, `EducacionAttemptLog`, `EducacionOwnershipChange` | Turnos y presencia (reparto apagado), intentos, cambios de dueño |

## 4. Integraciones

### mali-whatsapp → ONE (eventos)

Outbox en mali-whatsapp, `POST /api/crm-educacion/internal/channel-events` en ONE. ONE guarda y aplica (cron cada 30 s y
aviso inmediato). Tipos que aplica `applyOne`:

| Evento | Efecto en ONE |
| --- | --- |
| `education.lead.arrival` | Crea o une el ciclo con su captación (`sourceChannel: 'wa_mirror'`, `externalId: area:event_key`); guarda `waCycleId`, conversación y reconoce enlaces en `first_message_text` |
| `education.cycle.insert/update` | Etapa y asesor de mali-whatsapp (`applyWaCycleStage`); ONE arbitra. Un ciclo abierto sin llegada en ONE («Iniciar atención») entra como llegada de «Registro del asesor» (`applyWaCycleEvent`) |
| `wa.message.inbound` / `wa.message.ambiguous` | Respuesta del cliente (reinicia toques) o mensaje por atribuir |
| `wa.message.outbound`, `wa.template.followup`, `wa.campaign.send` | Toques |
| `meta.leadgen`, `tiktok.leadgen`, `widget.lead`, `web.lead` | Formularios; se omiten si la llegada del mismo origen ya está en la cola |

### ONE → mali-whatsapp

Trigger `enqueue_educacion_wa_stage` → `EducacionWaStageSync` → `PATCH /api/crm/education/cycles/:id/stage` y `/assignee` en
mali-whatsapp (30 por vuelta, aviso inmediato). mali-whatsapp no reabre ciclos cerrados. Se activa con `WA_STAGE_SYNC_ENABLED=1`
(en local está apagado).

### Prospectia

- Importación incremental cada 10 min por `-last_activity_at` hasta la marca anterior. Ciclo cerrado + la persona vuelve = ciclo
  nuevo; ciclo abierto + cambia el curso = mismo ciclo (`courseChange`).
- Webhook `POST /api/crm-educacion/webhooks/prospectia?token=…` (`conversation_updated`, `message_created`). Relee la conversación
  por API; no confía en el aviso. Adopta el asesor solo si cambia `assignee_id`.
- Etapa de ONE → atributo de conversación «Estados CRM» (`mali_one_stage`), cola `EducacionProspectiaStageSync`
  (`PROSPECTIA_STAGE_SYNC_ENABLED=1`). Revisión de respaldo cada 5 min, gana la etapa más avanzada.
- Contrato de la API: [../prospectia-contract.md](../prospectia-contract.md).

### Anura

Webhook `POST /api/crm-educacion/webhooks/anura` (Bearer `ANURA_WEBHOOK_SECRET`) e importación de CDR. Una llamada nuestra es un
toque y pasa «Por contactar» → «Contactado». El agente («Karol-108») se empareja con el catálogo de asesores. Una llamada de alguien
nuevo todavía no crea llegada. Contrato: [../anura-contract.md](../anura-contract.md).

### Vinculación ONE ↔ mali-whatsapp

Cascada teléfono (9 últimos dígitos) → @username de WhatsApp → correo (solo sugiere). Vincula solo los pares claros (uno abierto
en cada lado, misma línea); el resto va a «Vínculos por revisar». El BSUID no sirve entre WhatsApp y Prospectia. Cron cada 10 min.
Desaparece con la fase 5: ya no habrá dos ciclos que unir.

### En vivo

pg_notify `educacion_changed` → `GET /api/crm-educacion/events` (SSE). La web recarga lista y ficha en silencio. En mali-whatsapp,
un cambio de ciclo notifica `inbox_events` a los chats de la persona.

## 5. Procesos en segundo plano (ONE, proceso worker)

| Cada | Qué |
| --- | --- |
| 30 s | Aplicar eventos pendientes; colas hacia mali-whatsapp y Prospectia (además del aviso inmediato) |
| 1 min | Rellenar captación (`fill`, 500 por vuelta) |
| 5 min | Revisión de etapas de Prospectia |
| 10 min | Cierres automáticos; importación de Prospectia; vinculación ONE ↔ mali-whatsapp |

## 6. API

Pantalla, prefijo `/api/crm-educacion`: `queue`, `queue/filter-options`, `queue/advisors`, `cycles/:id`, `opportunities/*`,
`persons/*`, `leads/lookup`, `leads/add`, `leads/import`, `distribute`, `activities`, `captacion/catalog`, `captacion/sources`,
`payments/pending`, `payments/lookup`, `payments/associate`, `payments/shared-deposit`, `payments/confirm-caja`,
`payments/observe`, `wa-links/review`, `wa-links`, `wa-links/dismiss`, `events`.

Servicio (`/internal`): `channel-events`, `channel-events/apply`, `captures`, `cycles/by-wa/:waCycleId`, `payments/lookup`,
`payments/associate`, `sales/by-cycle/:id`, `opportunities/link-cycle`, `reconcile/wa-stages`, `reconcile/wa-links`,
`reconcile/wa-advisors` (sin `apply=1` solo devuelven el plan), `commercial-authority` (legado).

## 7. Variables de entorno (ONE)

```env
WHATSAPP_CRM_BASE_URL=            # mali-whatsapp
WHATSAPP_CRM_SERVICE_TOKEN=       # = CRM_SERVICE_TOKEN de mali-whatsapp
CRM_EDUCACION_SERVICE_TOKEN=      # mali-whatsapp → ONE
APP_URL=                          # enlace «Abrir ficha en ONE»
WA_STAGE_SYNC_ENABLED=1
PROSPECTIA_API_ACCESS_TOKEN=
PROSPECTIA_ACCOUNT_ID=21
PROSPECTIA_STAGE_SYNC_ENABLED=1
PROSPECTIA_WEBHOOK_TOKEN=
PROSPECTIA_SYNC_ONLY_CONVERSATION_IDS=   # solo pruebas; vacío en producción
ANURA_WEBHOOK_SECRET=
ANURA_CLIENT_ID= / ANURA_CLIENT_SECRET= / ANURA_REFRESH_TOKEN=
COMMERCIAL_AUTHORITY=wa           # legado, se retira
EDUCACION_LEADS_SHEETS_ENABLED=false     # espejo en Google Sheets, apagado
```

mali-whatsapp usa `MALI_ONE_API_URL` y `MALI_ONE_CRM_EDUCACION_SERVICE_TOKEN`.

## 8. Migración histórica (fase 4, hecha el 13/12)

Mismo evento `education.lead.arrival`, reenviado por tandas desde mali-whatsapp
(`POST /api/crm/education/one-arrivals/backfill?after=&limit=&apply=1`). Solo al crear el ciclo y si la llegada supera el plazo de
inactividad de su línea: cerrado en mali-whatsapp → entra cerrado («Perdido» → No interesado; el resto → Inactividad, con nota);
abierto sin actividad → Inactividad «N días sin actividad (migración)»; venta o pago reportado → abierto en «Pago reportado» hasta
que Caja confirme. El cierre de la migración no viaja a mali-whatsapp.

Resultado en producción: de 21.253 ciclos de mali-whatsapp, 21.188 tienen ciclo en ONE; 58 quedaron en «Requiere revisión»
(se unieron a un ciclo que ya tenía otro de mali-whatsapp); 7 no tienen llegadas. Quedaron 4.414 abiertos (41 en Pago reportado),
12.448 cerrados por inactividad y 1.350 cerrados porque ya lo estaban. Respaldo previo: `~/mali_one_pre_fase4.dump`.

## 9. Publicar

ONE y mali-whatsapp se publican juntos: **primero ONE, después mali-whatsapp**, salvo que la nota de la entrega diga lo contrario.

```bash
# ONE
cd ~/MALI-ONE && git pull && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
# mali-whatsapp (respalda, construye y comprueba salud)
cd ~/mali-whatsapp && BRANCH=migrate/v2 ./scripts/deploy-production.sh
```

El entrypoint de la API de ONE corre `prisma migrate deploy`. No usar `cp`/`scp`, SQL manual, `compose down -v` ni borrar
volúmenes. No revertir migraciones aplicadas.

## 10. Leer producción (solo lectura)

- SSH desde WSL: `ssh -i ~/.ssh/primeros_accesos.pem ubuntu@3.210.230.147`. Desde Windows las comillas se pierden: escribir un
  script local y mandarlo por stdin (`ssh … 'bash -s' < script.sh`).
- Contenedores: ONE `mali-one-api-1` (http), `mali-one-api-worker-1` (crons y colas), `mali-one-postgres-1`; mali-whatsapp
  `mali-whatsapp-api`, `mali-whatsapp-postgres`. El puerto 4000 de mali-whatsapp no está abierto en el host: usar `docker exec`.
- SQL de solo lectura:

  ```bash
  docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' mali-one-postgres-1 \
    sh -c 'psql -U "$POSTGRES_USER" -d "${POSTGRES_DB:-mali_one}" -At -F"|"' <<'SQL'
  select ...;
  SQL
  ```

- Leer Prospectia sin sacar el token: `docker exec mali-one-api-1 node -e "fetch(...)"` con `process.env.PROSPECTIA_*`.
- Logs: `docker logs --since 1h mali-one-api-1`; los crons, en `mali-one-api-worker-1`.

## 11. Probar en local

- ONE, en `apps/api`: `npm run test:crm-educacion` (unitarias) y `npm run test:crm-educacion:integration` (base local). Los
  tests nuevos se agregan a la lista del script en `apps/api/package.json`.
- mali-whatsapp, en `api`: `npm test` (usa `--experimental-vm-modules`; `npx jest` directo falla con PGlite).
- Bases locales en Docker: `mali-one-crm-test` (5433, `mali:mali`, `mali_one_crm_test`), `mali-whatsapp-postgres` (5435),
  Redis `one-e2e-redis` (6380).
- API de ONE: `cd apps/api && npx nest build && node --env-file=../../.env dist/main.js` con `DATABASE_URL` a 5433,
  `REDIS_URL` a 6380 y `PROCESS_ROLE=all`. Web: `cd apps/web && npx vite --port 5174` (5173 es de mali-whatsapp).
- **Copia de producción para probar en local** (hecha el 15/12): `pg_dump -Fc` en el servidor (solo lectura), sin los datos de
  `SesEventRecord` en ONE (643 MB de correo) ni de `meta_credentials` en mali-whatsapp, para que la copia local no pueda enviar
  mensajes reales. Se descarga con `scp`, se borra del servidor y se restaura con `pg_restore --no-owner --no-privileges` en
  `mali-one-postgres-1` (`mali_one`) y `mali-whatsapp-postgres` (`mali_whatsapp`), con las API detenidas. Los 2 errores de
  claves foráneas hacia `meta_credentials` son esperados. Antes de restaurar, revisar que el `.env` local no tenga token de
  Prospectia ni `WA_STAGE_SYNC_ENABLED`, y que `AWS_SES_ENABLED=false`.
- Login local: con `LOCAL_DEV_AUTH=1`, `/api/auth/dev-login?email=<correo>` (lista en `/api/auth/dev-users`). Con datos de
  producción, usar un usuario con el módulo de CRM Educación (por ejemplo, del equipo de coordinación). El de Google no funciona; hay login de desarrollo (`isLocalDevAuth`) o se firma un JWT con `JWT_SECRET` como cookie
  `mali_one_token`.
- En Windows, la API de mali-whatsapp en Docker no recarga sola: `docker restart mali-whatsapp-api`.
- Prueba de punta a punta: simular una llegada en mali-whatsapp y comprobar en ONE el ciclo, su captación, el `waCycleId` y que
  reenviar el mismo evento no duplica. Para cada fila de la tabla de clasificación de [negocio.md](negocio.md) comprobar Fuente
  y Medio.

## 12. Riesgos conocidos

- «Vínculos por revisar» no tiene paginación.
- 4 oportunidades sin conversación quedan para siempre en la cola de Prospectia (no causan errores).
- El @username de contactos de Prospectia importados hace tiempo puede faltar hasta que se reimporten.
- En ONE el cambio de asesor solo se limita en pantalla mientras los roles estén apagados.
