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
| `educacion-captacion.ts` / `.service.ts` | Clasifica Fuente, Medio, Campaña y Detalle; cierre histórico de la migración (`historicalClose`, `waReportedSale`); `report` para `GET captacion/report?from&to&category` (leads, ventas no anuladas y monto acordado por Fuente y Campaña; las ventas antiguas se unen por `waCycleId`) |
| `educacion-channel-event.service.ts` / `educacion-channel-apply.service.ts` | Guarda y aplica los eventos de mali-whatsapp (`applyOne`, `applyWaArrival`, `applyWaCycleStage`) |
| `educacion-cycle.service.ts` | Cola, ficha, asignación, reparto (`distributeUnassigned`), resumen para mali-whatsapp (`summaryForWaCycle`). Solo lista ciclos de ONE; de mali-whatsapp lee el «no leído». Detail: métricas de inactividad/toques (`inactive_days`, `touch_count`, etc.) |
| `educacion-stages.ts` | Catálogo de 10 etapas, normalización de slugs viejos, plazos de inactividad |
| `educacion-touch.ts` | `recordTouch` / `recordReply`: toques, 8.º intento, reinicio |
| `educacion-shift.service.ts` | Cierres automáticos; disponibilidad por día (`EducacionAdvisorAvailability`); `ensureAbsenceCover`; turnos weekday apagados para el reparto. `toReassignWhere(now, reassignPeople())`: «Para reasignar» con la regla de 3 días, el cambio de equipo (`EducacionMember.exitCategories`) y las bajas (sin rol en la copia; copia vacía = ninguna baja) |
| `educacion-advisor.ts` | `initialAdvisor`, `programOwner`, `assignGroup` y bloqueo transaccional por persona y programa. `advisorsForCategory(directorio, categoría, waPrograms, waLines)`: un ciclo de sede (`WA_SEDE_PROGRAMS`: norte, centro, sur) exige esa sede, como `applyAssigneeFromOne` de mali-whatsapp; `waLines` (phone_number_id del chat de cada ciclo, de `linesOf` + `EducacionWaQueueService.lineByCycle()`, que sale de `wa_phone_number_id` del snapshot) exige que el asesor pueda abrirlas (`lines` del catálogo de WA; `null` = todas; sin el dato, no filtra) y acepta a quien las tiene en `included_lines` aunque no sea asesor comercial. Se usa en `assignFromQueue` (con `relaxEligibility` solo la línea, `opensLines`), `distributeUnassigned`, `ensureAbsenceCover`, Conflictos, unir fichas, la entrada de leads (`initialAdvisor` con la línea de la llegada) y `GET opportunities/:id/eligible-advisors` (lista de «Reasignar»). `withProspectiaAccount`: con conversación de Prospectia, solo correos de `ProspectiaClientService.agentEmails()` (sin API, no filtra) |
| `educacion-search.ts` | Regla única de los buscadores: `searchWords`, `personSearch`, `cycleSearch` sobre `searchText`, columna que calcula Postgres con `educacion_search_text()` (no se escribe desde el código). Para buscar por otro dato, se cambia la columna en una migración. En la web, `lib/crm-educacion-search.ts` filtra las listas ya cargadas |
| `educacion-wa-stage-sync.service.ts` / `educacion-wa-queue.service.ts` | Etapa y asesor de ONE hacia mali-whatsapp; `reconcileAdvisors` solo planifica (ya no escribe) |
| `educacion-owner-review.service.ts` / `educacion-owner-batch.ts` | Bandeja de titulares inconsistentes + lote 189 (dry-run/apply) |
| `educacion-payment-flow.service.ts` | Reportar pago, depósito compartido, confirmar y observar en Caja |
| `educacion-sale-data.ts` | Datos mínimos para reportar un pago |
| `educacion-family.service.ts` | Familia y participantes |
| `educacion-duplicates.ts`, `educacion-duplicates.service.ts` | Fichas repetidas: `possibleDuplicates` (una persona) y `list` (todas) se calculan al leer, sin cola; `merge` mueve todo a una ficha en una transacción (`mergedIntoId`, alias `alias_wa_contact`, `alias_prospectia`, `alias_correo` en `EducacionPersonChannelRef`). `GET duplicates`, `POST persons/:id/merge`, `POST persons/:id/distinct` |
| `educacion-lead-entry.service.ts` | Añadir lead por teléfono e importar plantilla |
| `educacion-access.ts` | Qué vista abre cada rol (`educacionAccessOf`, `isEducacionCoordinator`) |
| `educacion-role.guard.ts` | Rutas que abren el asesor (`ADVISOR_ROUTES`) y el cajero (`CASHIER_ROUTES`). Una ruta nueva queda cerrada para ellos hasta agregarla |
| `educacion-members.service.ts` | Copia de los usuarios de mali-whatsapp (`EducacionMember`, con `exitCategories` = `exit_categories` de WA, migración `20261218230000_educacion_member_exit_categories`), cada minuto y al abrir «Asesores disponibles». Les da el módulo `crm_educacion` y lo quita a quien sale de mali-whatsapp |
| `educacion-live.service.ts`, `educacion-sync-listener.service.ts`, `pg-listen.ts` | Avisos en vivo (pg_notify → SSE y colas) |
| `prospectia/` | Importación, webhook, etapa hacia Prospectia, mapeo de atributos |
| `anura/` | Webhook e importación de llamadas |
| `../links/whatsapp-ref.util.ts` | `matchWhatsappLink`: reconoce enlaces de ONE en el primer mensaje |
| `../widgets/educacion/educacion-leads.service.ts` | Ficha web; crea el ciclo en ONE y no copia a mali-whatsapp |

Web: `apps/web/src/pages/crm-educacion-page.tsx`, `crm-educacion-cola-panel.tsx` (cola y ficha), `crm-educacion-caja-panel.tsx`,
`crm-educacion-family-panel.tsx`, `crm-educacion-conflicts-panel.tsx` (Coordinador → Conflictos: asesores distintos y fichas repetidas; lo masivo llama caso por caso a
`owner-review/:id`, `persons/:id/merge`, `persons/:id/distinct` o cierra el ciclo), `lib/crm-educacion-duplicates.ts` (regla de la unión masiva),
`crm-educacion-availability-panel.tsx` (Coordinador → Asesores disponibles). Ruta `/admin/crm-educacion`
(`?ciclo=<id>` abre una ficha).

**Titulares inconsistentes:** `GET /api/crm-educacion/owner-review`, `POST /api/crm-educacion/owner-review/:id`,
`POST /api/crm-educacion/owner-review/batch` (`dry_run: true|false`). Exigen `isEducacionCoordinator`. mali-whatsapp expone
`POST /api/crm/education/cycles/owner-review` y valida `review_version` en `PATCH .../assignee`.

**mali-whatsapp** (`api/src/leads/`):

| Archivo | Qué hace |
| --- | --- |
| `education-lead-workflow.service.ts` | `recordEntry`: cada llegada; encola `education.lead.arrival` en la misma transacción |
| `education-arrival-event.util.ts` | Arma el payload de la llegada |
| `mali-one-channel-event.service.ts` | Outbox `commercial_channel_outbox` → ONE (LISTEN + vuelta cada 30 s) |
| `mali-one-link-match.util.ts`, `mali-one-links-catalog.service.ts` | Reconocimiento de enlaces propio (se retira; ONE ya lo hace) |
| `maintenance-queue.processor.ts` | `expireDueCycles` apagado (fase 5) |

Bloque «En MALI ONE» del chat: `GET leads/one/cycle` (`cycleSummary`) y `web/.../ConversationsInboxPage.tsx` (`ProfileBlock`).
Puente de asignación (hasta el corte): el chat llama `POST /api/crm-educacion/internal/cycles/by-wa/:waCycleId/assign`
(`assignByWaCycleId` → `assignGroup`); coordinador reasigna, asesor solo claim (`claim_only`). Sin autoasignar por mensaje.
Permisos WA: `role-permissions.ts` + `education-assign-bridge.util.ts`. Documentación propia: `docs/LEADS.md`.

## 3. Datos (Prisma de ONE)

| Modelo | Qué guarda |
| --- | --- |
| `EducacionPerson`, `EducacionPersonChannelRef`, `EducacionFamilyChange` | Persona, referencias de canal, cambios de familia |
| `EducacionOpportunity` | El ciclo: etapa, asesor, `assignedAt`, toques, cierre, captación copiada (`captureSourceSlug`, `captureMedium`, `captureCampaign`), `waCycleId`, `waProgram` (programa en mali-whatsapp: `ca`, `ep`, `norte`, `centro`, `sur`), `prospectiaConversationId` |
| `EducacionCapture` | Cada llegada: sistema, id original, Fuente, Medio, Campaña, Detalle, `arrivedAt`. Única por `(sourceChannel, externalId)` |
| `EducacionLeadSource` | Lista editable de Fuentes |
| `EducacionConversation` | Enlaces a chats y llamadas. Única por `(opportunityId, system, externalId)` |
| `EducacionCrmActivity` | Historial: gestiones, cambios de etapa (`externalSystem`), llamadas de Anura, observaciones |
| `EducacionSale`, `EducacionSaleItem`, `EducacionPaymentApplication` | Venta, lo vendido y cada aplicación de Caja (`billingStatus`, `enrollmentRef` aún sin uso) |
| `EducacionPaymentPool`, `EducacionPaymentAllocation` | Depósitos compartidos |
| `EducacionChannelEvent` | Eventos recibidos de mali-whatsapp (deduplicados por `eventId`) |
| `EducacionWaStageSync`, `EducacionProspectiaStageSync` | Colas de etapa y asesor hacia mali-whatsapp y Prospectia |
| `EducacionPersonMatchReview` | Señales en conflicto al llegar, y decisiones de «Fichas repetidas»: `misma_persona` (con la copia de la ficha unida) y `personas_distintas` |
| `EducacionProspectiaCursor` | Marca de la importación incremental |
| `EducacionLead` | Fichas web recibidas (widget) |
| `EducacionAdvisorShift`, `EducacionAdvisorPresence`, `EducacionAdvisorAvailability`, `EducacionAttemptLog`, `EducacionOwnershipChange` | Turnos/presencia (reparto apagado), disponibilidad por día, intentos, cambios de dueño / cobertura |

## 4. Integraciones

### mali-whatsapp → ONE (eventos)

Outbox en mali-whatsapp, `POST /api/crm-educacion/internal/channel-events` en ONE. ONE guarda y aplica (cron cada 30 s y
aviso inmediato). Tipos que aplica `applyOne`:

| Evento | Efecto en ONE |
| --- | --- |
| `education.lead.arrival` | Crea o une el ciclo con su captación (`sourceChannel: 'wa_mirror'`, `externalId: area:event_key`); guarda `waCycleId`, conversación y reconoce enlaces en `first_message_text` (con curso, programa y sede del enlace); la continuidad se resuelve en ONE por persona y programa |
| `education.cycle.insert/update` | Etapa de mali-whatsapp (`applyWaCycleStage`). El correo identifica al autor y no cambia al titular. Un ciclo abierto sin llegada en ONE (botón «Iniciar ciclo») entra como llegada de «Registro del asesor» (`applyWaCycleEvent`) |
| `wa.message.inbound` / `wa.message.ambiguous` | Respuesta del cliente: quita los toques anteriores a ella. `ambiguous` (sin cita) se aplica igual si hay un solo ciclo candidato; con varios queda pendiente |
| `wa.message.outbound`, `wa.template.followup`, `wa.campaign.send` | Toques |
| `meta.leadgen`, `tiktok.leadgen`, `widget.lead`, `web.lead` | Formularios; se omiten si la llegada del mismo origen ya está en la cola |

### ONE → mali-whatsapp

Trigger `enqueue_educacion_wa_stage` → `EducacionWaStageSync` → `PATCH /api/crm/education/cycles/:id/stage` y `/assignee` en
mali-whatsapp (30 por vuelta, aviso inmediato). mali-whatsapp no reabre ciclos cerrados. Se activa con `WA_STAGE_SYNC_ENABLED=1`
(en local está apagado). El alta o vínculo de una oportunidad ya asignada también encola el envío. Los rechazos de
asesor quedan en `lastError` para reintento. El valor explícito `advisor_email: null` libera la asignación.
Con un pago en revisión y sin beneficiario (el cliente es el alumno), la misma cola envía `PATCH .../cycles/:id/contact`
(`reportPayment` encola aunque la etapa no cambie).
`missingReportData` es lo exigido al reportar; Caja valida con `missingSaleData`, para no bloquear reportes anteriores.
Actualizar primero la API de WhatsApp para que acepte ese contrato. Antes de conciliar, revisar el plan sin `apply`.

### Prospectia

- Importación incremental cada 10 min por `-last_activity_at` hasta la marca anterior. Ciclo cerrado + la persona vuelve = ciclo
  nuevo; ciclo abierto + cambia el curso = mismo ciclo (`courseChange`).
- Webhook `POST /api/crm-educacion/webhooks/prospectia?token=…` (`conversation_updated`, `message_created`). Relee la conversación
  por API; no confía en el aviso. Un cambio de `assignee_id` no transfiere el ciclo.
- Etapa de ONE → atributo de conversación «Estados CRM» (`mali_one_stage`), cola `EducacionProspectiaStageSync`
  (`PROSPECTIA_STAGE_SYNC_ENABLED=1`). Revisión de respaldo cada 5 min, gana la etapa más avanzada.
- Contrato de la API: [../prospectia-contract.md](../prospectia-contract.md).

### Anura

Webhook `POST /api/crm-educacion/webhooks/anura` (Bearer `ANURA_WEBHOOK_SECRET`) e importación de CDR. Una llamada nuestra es un
toque y pasa «Por contactar» → «Contactado». El agente («Karol-108») se empareja con el catálogo de asesores. Una entrante de alguien
sin ciclo abierto, contestada por un asesor de Educación, crea la llegada. Contrato: [../anura-contract.md](../anura-contract.md).

### SIGE (ofertas de Cursos de Arte)

`SigeOfertasService` (`apps/api/src/modules/catalog-educacion/sige-ofertas.service.ts`) lee de SIGE (MySQL `sige2`, sesión
READ ONLY) las programaciones vigentes de Cursos de Arte (`SIGE_OFERTAS_SQL` en `sige-ofertas.ts`: `estado = 1`, `fechaFin`
desde hoy, sin períodos «… EP» ni áreas que no son cursos) y las copia a `EducacionCatalogOferta`. Une curso y sede por
`sigeCursoId` / `sigeSedeId`. La que SIGE deja de traer queda `vigente = false`; si SIGE no devuelve filas no se da de baja nada.
API: `GET /api/educacion-catalog/ofertas?sedeId&periodo` (con el código `CAC-CURSO-P|V-MMAA`) y `POST …/ofertas/sync`.
Extensión Profesional no está en SIGE: cada curso o programa tiene el interruptor `crmDisponible`
(`PATCH /api/educacion-catalog/cursos/:id/crm` y `programas/:id/crm`).

Reporte de pago (modal `apps/web/src/pages/crm-educacion-payment-dialog.tsx`): `GET /api/crm-educacion/sale-offers?sede_id`
lista las ofertas de una sede y `GET …/sale-options` agrega `ep` (programas y cursos DCC/ACL con `crm`). En
`POST …/opportunities/:id/report-payment`, `offer_id` fija curso, horario (`edad · horario · período`) y sede, y guarda
`ofertaId` + `ofertaCodigo` en el reporte; un curso de Extensión Profesional pide versión y modalidad. También `receipt_type`
(boleta | factura con `invoice_ruc` + `invoice_name`) y `caja_note`. La persona guarda `documentType`, `gender` y `address`
(`PATCH …/persons/:id`); un DNI debe tener 8 dígitos.
Carrito: `lines[]` (`offer_id` o `item`, hasta 10, una sede) en el reporte; se guardan en `soldItems` (el primero también
en `soldItem`) y `participantId` = beneficiario del ciclo. Caja recibe `extra_items` y los devuelve en `confirm-caja`;
`syncCartItems` deja un `EducacionSaleItem` por curso y reparte el importe con `cartShares`.

En la EC2, SIGE está detrás de un stream de Nginx Proxy Manager (puerto 33060 → RDS 3306) cerrado por el Security Group. ONE
corre en la misma EC2: en producción se conecta directo al host de RDS por 3306 (`SIGE_MYSQL_HOST` = el host del
`proxy_pass` de ese stream, nunca la IP de la EC2: da `ECONNREFUSED` y la copia queda vacía). En local, túnel SSH por la EC2 al puerto 33061
(`ssh -i ~/.ssh/primeros_accesos.pem -N -L 33061:127.0.0.1:33060 ubuntu@3.210.230.147` desde WSL) y
`SIGE_MYSQL_HOST=host.docker.internal`.

### Vínculo ONE ↔ mali-whatsapp

Lo pone la llegada: el ciclo que crea o une `applyWaArrival` guarda `waCycleId` y `waContactId`. La vinculación en cascada
(teléfono, @username, correo) y «Vínculos por revisar» se retiraron el 15/12.

### En vivo

pg_notify `educacion_changed` → `GET /api/crm-educacion/events` (SSE). La web recarga lista y ficha en silencio. En mali-whatsapp,
un cambio de ciclo notifica `inbox_events` a los chats de la persona.

## 5. Procesos en segundo plano (ONE, proceso worker)

| Cada | Qué |
| --- | --- |
| 30 s | Aplicar eventos pendientes; colas hacia mali-whatsapp y Prospectia (además del aviso inmediato) |
| 1 min | Rellenar captación (`fill`, 500 por vuelta) |
| 5 min | Revisión de etapas de Prospectia |
| 10 min | Cierres automáticos; importación de Prospectia |
| 15 min | Ofertas vigentes de SIGE (si hay `SIGE_MYSQL_HOST` y `SIGE_MYSQL_PASSWORD`) |

## 6. API

Pantalla, prefijo `/api/crm-educacion`: `queue`, `queue/filter-options`, `queue/advisors`, `cycles/:id`, `opportunities/*`,
`persons/*`, `leads/lookup`, `leads/add`, `leads/import`, `distribute`, `activities`, `captacion/catalog`, `captacion/sources`,
`payments/pending`, `payments/lookup`, `payments/associate`, `payments/shared-deposit`, `payments/confirm-caja`,
`payments/observe`, `events`.

Servicio (`/internal`): `channel-events`, `channel-events/apply`, `captures`, `cycles/by-wa/:waCycleId`, `payments/lookup`,
`payments/associate`, `sales/by-cycle/:id`, `opportunities/link-cycle`, `reconcile/wa-stages`,
`reconcile/wa-advisors` (solo plan; `apply=1` rechaza — usar la bandeja de titulares).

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
EDUCACION_LEADS_SHEETS_ENABLED=false     # espejo en Google Sheets, apagado
SIGE_MYSQL_HOST= / SIGE_MYSQL_PORT=3306 / SIGE_MYSQL_USER= / SIGE_MYSQL_DATABASE=sige2 / SIGE_MYSQL_PASSWORD=   # solo lectura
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

Después de la migración `20261218190000_educacion_wa_program`, una vez: `docker exec mali-one-api-1 node
prisma/scripts/crm-educacion-wa-program-backfill.js` (cuenta) y con `-e APPLY=1` (escribe `waProgram` desde mali-whatsapp).
Hasta entonces los ciclos antiguos de sede siguen la regla de su categoría.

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
- **Copia de producción para probar en local** (hecha el 15/12 y el 16/12): `pg_dump -Fc` en el servidor (solo lectura), sin los datos de
  `SesEventRecord` en ONE (643 MB de correo) ni de `meta_credentials` en mali-whatsapp, para que la copia local no pueda enviar
  mensajes reales. Se descarga con `scp`, se borra del servidor y se restaura con `pg_restore --no-owner --no-privileges` en
  `mali-one-postgres-1` (`mali_one`) y `mali-whatsapp-postgres` (`mali_whatsapp`), con las API detenidas. Los 2 errores de
  claves foráneas hacia `meta_credentials` son esperados. Antes de restaurar, revisar que el `.env` local no tenga token de
  Prospectia ni `WA_STAGE_SYNC_ENABLED`, y que `AWS_SES_ENABLED=false`. Después, reemplazar `users.password_hash` en
  mali-whatsapp y, si la copia ya trae la migración `20261217200000_disable_jit`, ejecutar `ALTER DATABASE mali_one SET jit = off`
  (la copia no incluye ese ajuste).
- Login local: con `LOCAL_DEV_AUTH=1`, `/api/auth/dev-login?email=<correo>` (lista en `/api/auth/dev-users`). Con datos de
  producción, usar un usuario con el módulo de CRM Educación (por ejemplo, del equipo de coordinación). El de Google no funciona; hay login de desarrollo (`isLocalDevAuth`) o se firma un JWT con `JWT_SECRET` como cookie
  `mali_one_token`.
- En Windows, la API de mali-whatsapp en Docker no recarga sola: `docker restart mali-whatsapp-api`.
- Prueba de punta a punta: simular una llegada en mali-whatsapp y comprobar en ONE el ciclo, su captación, el `waCycleId` y que
  reenviar el mismo evento no duplica. Para cada fila de la tabla de clasificación de [negocio.md](negocio.md) comprobar Fuente
  y Medio.

## 12. Riesgos conocidos

- 4 oportunidades sin conversación quedan para siempre en la cola de Prospectia (no causan errores).
- El @username de contactos de Prospectia importados hace tiempo puede faltar hasta que se reimporten.
- El módulo `crm_educacion_coordinator` ya no da permisos: cuenta el rol de mali-whatsapp.

### Toques y pago por participante (2026-12-15)

El resumen de ciclo para WhatsApp incluye payment_data. El POST interno payments/complete comprueba el participante y completa datos sin registrar un pago. El reporte posterior en payments/associate comprueba el identificador de participante cuando se envía. Publicar la API de ONE antes de actualizar WhatsApp.

### Familia y Caja

Aplicar 20261215160000_educacion_family_role y regenerar Prisma. El campo familyRole de EducacionPerson es nullable y se limpia al desvincular a la persona. El endpoint additional-cycle admite member_id y conserva el ID del contacto. POST persons/:id/family/payment crea las ventas y EducacionPaymentPool con estado family y sus asignaciones dentro de una sola transacción serializable. Cada `share` admite `price_total` e `item` o `lines`; el cuerpo admite `without_treasury_method`, comprobante, imagen y `caja_note`, como report-payment. Sin Tesorería, las validaciones comparten `providerPaymentId = sin_operacion:<pool>`. La primera confirmación de Caja vincula el proveedor y la operación. Las demás verifican esa referencia, el importe total y el asignado. El código de operación es único en el registro de depósitos compartidos.

## 13. Backlog producto 16/12 (mapa de código)

Estado del flujo: [../crm-educacion.md](../crm-educacion.md#pedidos-de-producto-16122026--plan-sin-implementar). Oleada A + B (#1) + C (#6–#12) hechos en local.

| # | Dónde tocar |
| --- | --- |
| 1 | **Hecho local:** `EducacionAdvisorAvailability` + migración `20261216140000`; `GET/PUT availability`; `filterAvailable` en `distributeUnassigned`; `ensureAbsenceCover` en inbound WA; sync WA usa `nextActionOwnerEmail`; UI `crm-educacion-availability-panel.tsx` |
| 2 | **Hecho local:** `AddLeadDialog` (lead); «Añadir toque» en Resumen (Actividad reciente) y pestaña Actividad → `first-contact`; dueño o `can_assign` |
| 3 | **Hecho local (corregido):** lista `max-h`+overflow; ficha `lg:sticky`+`max-h`+overflow en `crm-educacion-cola-panel.tsx` |
| — | **Tablero (local):** `CycleBoard` altura viewport + scroll por columna; búsqueda compartida (`params.query`) con debounce y empty «Sin coincidencias»; ficha en Dialog |
| 4 | **Hecho local:** línea ONE en header WA (`ConversationsInboxPage`); sin 3ª columna |
| 5 | **Hecho local:** fecha flotante en `InboxMessageScroller` + `data-chat-date` |
| 6 | **Hecho local:** `PAYMENT_METHODS_WITHOUT_TREASURY` (12 medios); API exige N° ≥4; UI ONE/WA sin «opcional» |
| 7 | **Hecho local:** ONE y WA permiten elegir o crear participante y enviar datos del catálogo a Caja. **UI:** un solo «Reportar pago» en ficha (`lookup` + `report-payment`; sin CTA Asociar ni dependencia de `waCycleId` para el botón) |
| 8 | **Hecho local:** `EducacionPaymentReport` + migración `20261216120000`; `listCaja`/`confirm`/`observe` por `report_id`; los pagos anteriores se recuperan con la migración `20261216183000` y lo dudoso sale en `issues` de `GET payments/pending` (lo del asesor, que resuelve con `POST opportunities/:id/unclear-payment`) y en `GET payments/data-issues` (fallos de datos) |
| 9 | **Hecho local:** Pendientes prioriza reportes observados incluso en ciclos cerrados. `correctedFromId` enlaza una única corrección al original |
| 10 | **Hecho local:** banner `observacion_caja` + auto tab Pago + `showPayment` |
| 11 | **Hecho local:** `proofMessageId` → WA verifica conversación y lee S3 → ONE guarda `EducacionPaymentProof`. Caja usa `GET payments/:id/proof` |
| 12 | **Hecho local:** `crm-educacion-caja-panel.tsx` tabs + tabla + copiar; `GET payments/pending?status=` |
