# Changelog — crm-educacion

Formato: entradas en orden inverso (lo más reciente arriba). Cada mejora del módulo debe registrarse aquí.

## [2026-12-18] — Cambio de equipo del asesor (local, sin commit)

- «Para reasignar» suma, de quien cambió de equipo, lo por contactar del equipo que dejó y lo que lleva 3 días sin respuesta del
  cliente; y de quien dejó de trabajar, todo lo abierto. El pago reportado se queda con su asesor (`toReassignWhere`).
- `EducacionMember.exitCategories` guarda los equipos que dejó (de `exit_categories` de mali-whatsapp).
- Elegir asesor exige la línea del chat del lead (snapshot `wa_phone_number_id`) y acepta a quien la tiene incluida a mano, también
  con `relaxEligibility`. Nuevo `GET opportunities/:id/eligible-advisors` para la lista de «Reasignar».
- «Asesores disponibles» pide confirmación al cambiar de equipo, con sus leads abiertos, por contactar, promesas y pagos reportados.
- «Para reasignar» en grupo: casillas, página o todo el filtro; elige asesor, confirma con resumen, guarda uno a uno con «Detener»
  y lista de fallos.

## [2026-12-18] — Conflictos: asesores y fichas repetidas en un solo panel (local, sin commit)

- Coordinador → «Conflictos» reemplaza a «Conflictos de asesores» y «Fichas repetidas». Filtra por tipo, motivo, antigüedad y texto,
  y acciona por registro, marcados, página o todo el filtro. Si mali-whatsapp no responde, las fichas repetidas siguen disponibles.
- Fichas repetidas: unir varias o marcarlas como personas distintas. La unión masiva no cierra ciclos y deja fuera los pagos.
- Unir fichas, una o varias, siempre pide confirmación con un resumen y el riesgo de mezclar a dos personas.
- Reasignar y repartir también piden confirmación con un resumen. Repartir cuenta los ciclos reales, sin los filtros de la pantalla.
- Cada registro enlaza a sus chats de WhatsApp y Prospectia.
- Corregido: «Cerrar ciclos» fallaba siempre, porque `patchCommercial` rechazaba Inactividad. Ahora la acepta solo de coordinación al cerrar.

## [2026-12-18] — Llamadas de Anura al buzón de voz (local, sin commit)

- Una saliente que Anura da como contestada con menos de 5 s cobrados queda como «Buzón de voz» (`mapResult`): el buzón del
  celular contesta y el asesor cuelga. Sigue contando como toque y pasa a Contactado, pero ya no reinicia los toques como si el
  cliente hubiera respondido. Anura no tiene un dato de buzón para salientes.
- Llamadas ya guardadas: las corrige la migración `20261218210000_educacion_anura_buzon_backfill`. En los ciclos abiertos el buzón
  vuelve a contar como toque, junto con los toques que había reiniciado, salvo los anteriores a una respuesta real del cliente.
  Con chat en Prospectia solo se recuperan los buzones, porque ahí no queda registro de cuándo respondió.
- La migración no cierra ciclos ni cambia etapas: con 8 toques o más, el siguiente toque inicia la espera de 24 h.
- Webhook: la llamada se guarda con su hora de inicio (`dialtime`, texto en hora de Lima). Antes quedaba la hora de fin.
- Correo del asesor: sale de su cuenta en Anura (API, por ID de cuenta) y no del nombre; el nombre queda de respaldo. Reconoce a
  Tony, Angie y Melisa, que en el CRM son «Asesor 1», «Asesor 2» y «Asesor 3». Solo aplica a llamadas nuevas.
- Aviso de vencimiento de `ANURA_REFRESH_TOKEN`: banner en Herramientas → Llamadas Anura 3 días antes de expirar, si ya venció,
  está truncado o el SSO lo rechazó; el rechazo devuelve 400 legible en vez de 500. La importación aplica los CDR en orden
  cronológico para que una respuesta posterior apague toques previos.
- En producción (18/12): importación de 270 h para rellenar el hueco del 8 al 17/12.
- `anura-contract.md`: la plantilla del webhook usaba `${...}`; Anura usa `{{ variable }}`. Con la plantilla vieja Anura mandaba el
  texto sin reemplazar y ONE respondía `no_phone`: el webhook nunca guardó una llamada.

## [2026-12-18] — Buscadores más amplios y rápidos, y vistas en vivo (local, sin commit)

- Todas las listas del CRM tienen buscador: cola y tablero, Caja, Conflictos de asesores (nuevo), Llamadas (nuevo), Historial de
  captaciones (nuevo), Pagos con fallos de datos (nuevo), Equipo y «Unir a alguien».
- Buscan por nombre, DNI, teléfono (también el adicional, con o sin +51 y con espacios), correo, alumno, curso, sede, curso vendido
  y operación. No importan tildes, mayúsculas ni el orden, y se pueden mezclar: «rosa cerámica».
- Columna calculada `searchText` en Persona, Ciclo, Venta e Ítem (migración `20261218200000_educacion_search_text`). Postgres la
  mantiene sola. Con 24.736 ciclos la cola bajó de 0,7–1,3 s a 0,2–0,5 s; «maria» pasó de 460 a 633 resultados.
- Historial de captaciones necesita la versión de mali-whatsapp con `search_text`: publicar juntos.
- Caja y Conflictos de asesores se actualizan solos, como la cola, sin cerrar lo abierto (`crm-educacion-live.ts`).

## [2026-12-18] — Cursos de Arte y Extensión Profesional dejan de salir como «Posible duplicado» (local, sin commit)

- Un redireccionamiento ya no une un chat de CA a un ciclo de EP (ni al revés): solo se une sin categoría a un ciclo
  «general» (`ingestCapture`). Antes la persona quedaba con un solo ciclo mezclado y marcado para revisión.
- Otro chat de mali-whatsapp del mismo programa se combina en el ciclo abierto sin marcar «Requiere revisión»
  (`applyWaArrival`); el chat se encuentra por su captura.
- En producción (18/12): se quitó la marca a 75 ciclos que solo la tenían por un segundo chat (55 con Prospectia, reencolados
  para sincronizar). Quedan 84 marcados: los del Excel de Codex y los de personas que comparten teléfono o correo con otra.
  Dos chats de CA abiertos que estaban dentro de ciclos de EP (13813 y 18074) tienen ya su ciclo de CA.
  Respaldo: `~/backups/dup-fix-20261218162546-dry0.log`.

## [2026-12-18] — Ciclos con conversación en Prospectia solo para asesores con cuenta allá (local, sin commit)

- Reparto, cola y cobertura no dan un ciclo con conversación de Prospectia a quien no tiene cuenta en Prospectia
  (`withProspectiaAccount`, `agentEmails`). Antes se asignaba igual y Prospectia conservaba otro asignado o ninguno.
- Un ciclo nuevo desde Prospectia sin titular en ONE hereda a quien tiene la conversación allá (`initialAdvisor`).
- La sincronización avisa en el log cuando el asesor no tiene cuenta en Prospectia.
- En producción (18/12): Gilbert ya no trabaja. Sus 506 ciclos abiertos y 21 de los Asesores 1–3 con Prospectia pasaron a
  asesoras habilitadas (Dhayanis 253, Marita 247, el resto por continuidad con Prospectia o en CA). Gilbert, no disponible
  hasta el 17/03/2027; quitarlo también de mali-whatsapp.

## [2026-12-18] — Ciclos de sede solo para asesores con esa sede (local, sin commit)

- Nuevo `EducacionOpportunity.waProgram` (migración `20261218190000_educacion_wa_program`), copiado del programa de la llegada de
  mali-whatsapp. Un ciclo de Norte, Centro o Sur solo se asigna a quien tiene esa sede en mali-whatsapp: reparto, cola,
  cobertura por ausencia, asesor inicial y bandeja de titulares. Antes ONE los daba a cualquier asesor y mali-whatsapp rechazaba
  la asignación (`asesor_sin_acceso_al_programa`).
- Script `prisma/scripts/crm-educacion-wa-program-backfill.js` para completar `waProgram` tras publicar.
- En producción (18/12): 106 ciclos de sede pasaron a Asesor 1 (Norte, 52), Asesor 2 (Centro, 37) y Asesor 3 (Sur, 17).
  Quedan con coordinadores los que ellos tomaron. Siguen 18 rechazos de CA/EP cruzados, por revisar.

## [2026-12-18] — Asignar desde el chat: ciclos unidos y cierres de la migración (local, sin commit)

- Asignar, el resumen junto al chat, la ficha (`wa-cycle-<id>`) y los datos de pago encuentran el ciclo de ONE aunque la
  llegada de esa línea se haya unido a otro ciclo de la persona: se busca por `payload.wa_cycle_id` de la captura. Antes daba
  «Ciclo no encontrado en ONE».
- Asignar desde el chat un ciclo cerrado por la migración lo reabre en la etapa del chat y lo asigna. Con otro ciclo abierto
  en el programa, asigna ese. «Tomar lead» y los demás cierres siguen rechazados, con un mensaje claro.
- Un mensaje en vivo que llega junto con el aviso histórico (hora anterior al cierre de la migración) ya reabre el ciclo.
- Script `prisma/scripts/crm-educacion-reabrir-migracion-2026-12-18.sql` para los 3 ciclos que ya quedaron así.

## [2026-12-18] — «Para reasignar» muestra la fecha de asignación (local, sin commit)

- En esa vista (lista y tablero) cada ciclo muestra «Asignado <fecha>» en vez del último contacto, que se mueve cuando el cliente escribe y hacía parecer recientes ciclos asignados hace 3 días o más. La cola devuelve `assigned_at`.

## [2026-12-18] — Roles, equipos y horario (local, sin commit)

- Cada rol abre su vista: asesor, su bandeja; cajero, Caja; los demás, las tres. El servidor lo revisa por ruta.
- «Asesores disponibles» muestra correo, rol, equipo, área, categorías, líneas y horario. Rol y equipo se guardan en mali-whatsapp (`GET/PATCH /crm-educacion/team`); el resto es de solo lectura.
- Los usuarios de mali-whatsapp reciben el módulo CRM Educación. En «Accesos MALI ONE» ese módulo ya no se edita.
- Horario semanal sembrado para 10 asesores; el día de descanso no entra al reparto.
- Migración `20261218180000_educacion_miembros_y_horario`. Necesita la versión de mali-whatsapp con `GET /api/crm/education/users`: publicarla antes.

## [2026-12-18] — Un pago para varios alumnos (local, sin commit)

- «Reportar pago» tiene «+ Agregar otro alumno»: cada uno en su ciclo, con su curso e importe; operación y comprobante una sola vez. Reemplaza «Reportar pago familiar», que no enviaba el curso ni el comprobante a Caja.
- También con pagos que no están en Tesorería. Caja puede usar el mismo N° de comprobante para todos.
- Corrige el reparto reportado con el número de pago de Mercado Pago cuando la operación tiene además referencia externa.
- Prueba nueva en `educacion-family.integration.test.ts`.

## [2026-12-18] — Qué compra según la línea (local, sin commit)

- Ficha → Datos del ciclo: «Editar curso de interés» cambia curso y sede sin reportar pago (`PATCH opportunities/:id` acepta `interest_sede`). El interés anterior queda en `interestOptions`; un ciclo cerrado no se edita.
- Extensión Profesional: programa → curso → versión → modalidad. Los Cursos Libres piden inicio (MMAA) en vez de versión.
- Caja también ve los cursos de Extensión Profesional, no solo los programas.
- Cursos de Arte: sede → períodos → curso → horarios, con la fecha de la última copia de SIGE.
- mali-whatsapp usa el mismo formulario y el mismo carrito: `internal/payments/options` acepta `sede_id` y devuelve `ep`; `internal/payments/associate` acepta `lines`.

## [2026-12-18] — Bandeja y ficha por cliente (local, sin commit)

- La ficha es del cliente: una tarjeta por ciclo abierto (se despliega una a la vez) y los cerrados en «Historial de ciclos». Muestra todos sus ciclos, también los de otro asesor.
- Cada ciclo tiene Resumen (con su alumno), Pagos y Actividad. La actividad es solo la de ese ciclo.
- «Alumnos y pagos» pasa a «Familia», arriba. «Otro curso o alumno» abre otro ciclo.
- Un ciclo ganado muestra «Reportar pago» a su asesor, para las cuotas.
- Corrige el error 500 al ordenar la bandeja por fecha de llegada.
- La bandeja muestra una fila por cliente, ordenada por su ciclo más urgente, y las tarjetas cuentan clientes (`by_client=1` en `GET /crm-educacion/queue`). Cerrados: solo clientes sin ciclos abiertos en esa cartera y programa.
- El Tablero y los filtros siguen trabajando por ciclo: un cliente entra si uno de sus ciclos cumple todos los filtros.
- Prueba nueva: `educacion-client-queue.integration.test.ts`.

## [2026-12-18] — Contacto y alumno en «Reportar pago» (local, sin commit)

- Reportar exige tipo de documento y género también en el servidor, desde ONE y desde mali-whatsapp.
- Un alumno nuevo con un documento que ya tiene ficha responde `document_exists`; se usa esa ficha solo si el asesor confirma, sin pisar sus datos. Editar una ficha tampoco acepta el documento de otra persona.
- Si el cliente es el alumno, sus datos van al contacto de mali-whatsapp por la cola `EducacionWaStageSync`.

## [2026-12-17] — Bandeja rápida (local, sin commit)

- **PostgreSQL:** se desactiva JIT en la base de ONE (migración `20261217200000_disable_jit`). Compilaba ~1 s por consulta de la bandeja; sin JIT salen en ~30 ms.
- **Prospectia:** la bandeja ya no espera sus no leídos (hasta 28 s en producción). Usa la última lectura, la renueva de fondo cada 90 s y las pantallas recargan solas si cambió. Tras reiniciar la API, esos no leídos aparecen unos segundos después.
- **Pantalla:** la lista y los contadores no esperan a la lista de asesores.
- **Ficha:** el enlace al chat sale de la última copia de la cola de mali-whatsapp, que se lee al arrancar la API y se renueva de fondo.
- mali-whatsapp reescribe la consulta de `unread-cycles` (ver su `LEADS-CHANGELOG.md`).

## [2026-12-17] — Correcciones de la revisión de punta a punta (local, sin commit)

- **Respuestas del cliente:** quitan los toques anteriores a la respuesta y conservan los posteriores, aunque lleguen tarde. Un mensaje sin cita se aplica si el chat tiene un solo ciclo abierto. Un evento con error ya no frena a los demás.
- **Ciclos duplicados:** dos avisos a la vez del mismo teléfono crean una persona y un ciclo. El curso se compara sin mayúsculas ni tildes. Un contacto de Prospectia con ciclo abierto del mismo programa se une a él; su etapa se sigue sincronizando (migración `20261217100000_educacion_prospectia_joined_cycle`).
- **Asignación:** si el titular está ausente, repartir o asignar crea la cobertura del día. Una llamada no contestada no crea ciclo. Importar rechaza un programa desconocido.
- **Pagos:** la misma operación no se reporta para otra persona (salvo familia). Caja no valida una operación distinta de la reportada ni repite un comprobante. El asesor puede indicar el precio total si se paga en partes.
- **Anular validación:** Caja puede anular desde Boleteados, con motivo. El reporte vuelve a Por boletear y, si era el único pago, la venta y el ciclo se reabren. No anula la boleta emitida.
- **Pago observado:** impide el cierre automático. Si el asesor cierra el ciclo, el pago queda Descartado y la venta, anulada.
- **Posible duplicado:** aviso en la lista y en la ficha; Coordinación lo cierra con «Ya lo revisé».
- **Captación:** cuenta como venta solo la validada por Caja.
- Se retira `closeCycle` (sin uso) y los índices `LOWER` que las consultas no usaban.
- Datos de producción: `prisma/scripts/crm-educacion-correccion-2026-12.sql` (ensayo por defecto; `-v aplicar=1` guarda). Sin ejecutar.

## [2026-12-16] — Pendientes: no leídos sin snapshot pesado (local, sin commit)

- Pendientes y el badge de no leído usan `GET /api/crm/education/unread-cycles` (solo ids abiertos con inbox_unread), no el `queue-snapshot` completo.
- Caché de no leídos ~20 s; cada `NOTIFY` de WA invalida esa caché, no el snapshot de 90 s.
- El filtro «interacción WhatsApp / sin chat» se resuelve con datos locales (`waCycleId` / conversaciones), sin bajar la cola entera.

## [2026-12-16] — Conciliación histórica de Caja (local, sin commit)

- Migración `20261216183000_educacion_caja_reconciliation`, repetible. Recupera en Por boletear las ventas abiertas con código cuyo ciclo está abierto y en revisión o en Pago reportado; si la venta no tenía vínculo, exige además un único ciclo WA con el mismo contacto y la vincula. Recupera en Boleteados las ventas ganadas ya vinculadas, con su comprobante. No crea ventas, aplicaciones ni comprobantes.
- La etapa Pago reportado sin venta ni código no entra en Caja.
- Caja muestra «Revisar conciliación» (`GET payments/reconciliation`, solo lectura): ciclos cerrados sin venta, ventas sin vincular, revisiones sin venta e inconsistencias entre ventas, ciclos y reportes.
- El ciclo en revisión sin venta aparece en Pendientes como «Completar pago» y abre la pestaña Pago con el formulario.
- Se retira `ensureLegacyPendingReports()`: leer Caja ya no crea reportes. Caja no valida sin reporte pendiente ni con venta y ciclo que no coinciden.
- Las pruebas de integración corren en serie (`--test-concurrency=1`): en paralelo chocaban las transacciones serializables.

## [2026-12-16] — Ficha: Estado del ciclo (inactividad / toques)

- Resumen muestra «Estado del ciclo» bajo Observación: días sin actividad (umbral 30 CA/otros, 60 EP), toques X/8 y última interacción (Asesor|Lead).
- `GET …/cycles/:id/detail` expone `last_interaction_at`, `inactivity_side`, `inactive_days`, `inactivity_threshold_days`, `touch_count`, `touch_limit`.
- Conversaciones en Datos del ciclo: enlaces WhatsApp / Prospectia (no lista larga).

## [2026-12-16] — Toques, fin de cobertura y consulta de Caja

- Añadir lead muestra cuándo el ciclo corresponde a otro asesor. ONE comprueba el titular y la cobertura del día antes de guardar el toque. Se conserva la gestión de coordinación desde la ficha.
- El worker revisa las coberturas cada diez minutos, incluida la medianoche de Lima. Al volver el titular, registra la restitución y encola la actualización del chat. También se revisa al marcar disponible para hoy.
- Caja filtra por participante, contacto, documento, operación y fechas de reporte en Lima. Cada pestaña muestra su total filtrado. La tabla permite 25, 50 o 100 filas y copiar los datos de facturación juntos.

## [2026-12-16] — Puente: asignar asesor desde chat WA → ONE

- `POST /api/crm-educacion/internal/cycles/by-wa/:waCycleId/assign`: mali-whatsapp escribe titular en ONE (`assignGroup` persona+programa).
- `claim_only` rechaza si ONE ya tiene asesor (claim del asesor comercial).
- Elegibilidad relajada en el puente: basta con que el correo esté en el directorio de Educación (no exige programa/rol estricto como la cola).
- El trigger de `advisorEmail` sigue encolando sync ONE→WA.

## [2026-12-16] — Correcciones por pago, datos de boleta y comprobantes

- Pendientes incluye observaciones de ventas ganadas. Corregir crea un reporte vinculado al original y conserva la imagen salvo que se adjunte otra desde WA.
- El asesor prepara la matrícula en ONE o WA. Caja puede corregir el detalle al validar cada reporte.
- Migración aditiva `20261216160000_educacion_payment_corrections`. Las imágenes nuevas se guardan aparte de los listados. Los enlaces históricos siguen disponibles.

## [2026-12-16] — Un solo «Reportar pago» + copy Tesorería (local, sin commit)

- Ficha (pestaña Pago): se quita el CTA «Asociar pago»; queda un solo «Reportar pago» (asesor/cover, con o sin WA).
- El formulario incluye búsqueda en Tesorería (`payments/lookup`) y «No encuentro la operación en Tesorería» (medios + N°); guarda siempre con `report-payment` de ONE.
- Copy UI: textos visibles «Treasury» → «Tesorería» (ficha, panel utilitario, Caja). WA associate: mismo checkbox.
- Matiz: la API `payments/associate` sigue exigiendo `waCycleId` si se usa por ese camino; la ficha no depende de ella.

## [2026-12-16] — Tablero: scroll por columna + búsqueda (local, sin commit)

- Scroll: tablero con altura viewport; cada columna `overflow-y-auto` (horizontal si hay muchas etapas). Misma idea que lista #3.
- Búsqueda: el input compartido Lista/Tablero ya iba en `params.query`; se añade debounce 250 ms en tablero y empty «Sin coincidencias».
- Ficha en tablero sigue en diálogo (sin sticky lateral).

## [2026-12-16] — #3 ficha sticky al scrollear lista (local, sin commit)

- Causa: `max-h` en el grid sin altura real; KPIs/filtros arriba → scrolleaba la página y la ficha se iba.
- Fix: lista con `lg:max-h`+`overflow-y-auto`; ficha `lg:sticky lg:top-4` + `max-h`+`overflow-y-auto` en su panel.

## [2026-12-16] — Caja vacía post-`EducacionPaymentReport` (local, sin commit)

- Causa: `listCaja` solo leía `EducacionPaymentReport`; pendientes legacy (`paymentReviewPending` sin fila de reporte, p. ej. venta solo por `waCycleId`) no aparecían en ningún tab.
- Fix: `ensureLegacyPendingReports()` en lectura (pending/all) + resolución de oportunidad huérfana; tests en `educacion-payment-flow.caja.test.ts`.

## [2026-12-16] — #1 disponibilidad asesores (local, sin commit)

- Calendario por día Lima (`EducacionAdvisorAvailability`); sin fila = disponible; desmarcar = ausente.
- Coordinador → Gestión: grilla 14 días; `GET/PUT /api/crm-educacion/availability`.
- Reparto carga/equitativo excluye ausentes. Inbound WA: cobertura temporal (`nextActionOwnerEmail` + chat WA) sin cambiar titular.
- Migración aditiva `20261216140000_educacion_advisor_availability`. Tests en `educacion-availability.test.ts`.

## [2026-12-16] — #11 comprobante WA + #12 vista Caja (local, sin commit)

- WA: «Adjuntar comprobante» en imágenes del chat (solo Promesa de compra / Pago reportado); envía `proofUrl` al associate.
- ONE: `EducacionPaymentReport.proofUrl`; Caja muestra enlace al comprobante.
- Caja: tabs Por boletear / Boleteados / Observados / Todos; tabla densa con copiar; orden reciente→antiguo; detalle en fila.

## [2026-12-16] — #8 varios reportes pendientes (local, sin commit)

- Tabla `EducacionPaymentReport`: cada reporte se acumula; Caja ve y valida uno a uno (`report_id`).
- Migración aditiva `20261216120000_educacion_payment_report` con backfill de pendientes actuales (`proofUrl` incluido).

## [2026-12-16] — #7 participante en pago + #10 banner Caja (local, sin commit)

- Pestaña Pago: elegir/crear participante inline (`PaymentParticipantPicker` → PUT participant).
- mali-whatsapp: editar datos del participante actual; otro → link a Familia en ONE.
- Observación de Caja: banner en Pago y abre el formulario automáticamente.

## [2026-12-16] — #6 medios sin Treasury + #9 observados Caja (local, sin commit)

- 12 medios sin Treasury (lista de negocio); todos exigen N° de operación en API y UI (ONE + WA).
- Observación de Caja usa `observacion_caja` y va primero en Pendientes (antes que no leídos). Re-reportar limpia la tarea.

## [2026-12-16] — #2 «Añadir toque» más visible (local, sin commit)

- «Añadir toque» en Resumen (Actividad reciente) y pestaña Actividad; no en el encabezado.
- Visible si eres dueño del ciclo o puedes asignar (`can_assign`).

## [2026-12-16] — Oleada A UX (local, sin commit)

- Lista CRM: scroll independiente lista/ficha (ver corrección #3 sticky más arriba).
- «Añadir lead» muestra nombre, teléfono, curso, etapa y asesor; «Añadir toque» en Resumen y Actividad sobre el ciclo abierto.
- mali-whatsapp: bloque ONE fuera del header (3ª columna / sheet); fecha flotante al scrollear el chat.

## [2026-12-15] — Familia editable desde Cola del equipo (local)

- «Otra persona» y el resto del bloque Familia ya no quedan bloqueados si el ciclo no tiene asesor o lo mira un
  coordinador: `canEdit` admite dueño o quien puede asignar.

## [2026-12-15] — titulares inconsistentes ONE ↔ WhatsApp (local, sin prod)

- Bandeja Coordinador → «Titulares»: listado con evidencia, decisión manual y simulación del lote 189.
- API `owner-review` / `owner-review/batch` con permiso real de coordinación; lote cerrado en `educacion-owner-batch.ts`.
- `reconcileAdvisors` ya no escribe asesores (evita sobrescribir WhatsApp). mali-whatsapp: `education-owner-review.ts` +
  `review_version` al aplicar titular desde ONE.

## [2026-12-15] — Familia, ciclos adicionales y reparto de depósitos (local)

- Familia permite indicar el parentesco, abrir otro ciclo para el mismo contacto y consultar las fichas desde el historial.
- El reporte familiar distribuye una operación entre varios ciclos. Caja ve el total y valida cada importe por separado.
- Migración aditiva 20261215160000_educacion_family_role. No cambia las familias existentes.

## [2026-12-15] — Pendientes y pago por participante (local)

La vista del asesor oculta fuente, medio y campaña. En Resumen se registra el toque manual. En Pendientes aparecen primero los no leídos, luego los recordatorios de hoy y vencidos (Lima) y después el resto. WhatsApp puede completar los datos que ONE pide para el pago.

## [2026-12-15] — asignación por persona y programa (local)

- Alta, continuidad histórica y reparto usan el mismo programa. El reparto bloquea el grupo, respeta los titulares activos y cuenta ciclos.
- ONE valida al asesor y conserva los rechazos de WhatsApp para reintento. La ficha identifica líneas y otros programas.
- Prueba de integración con dos repartos concurrentes, continuidad y reasignación independiente de CA y EP.

## [2026-12-15] — captación: Prospectia, Anura y reporte (local, sin commit)

- Prospectia: `ProspectiaClientService.firstClientMessage` y `ProspectiaIngestService.oneLink`. Al crear un ciclo se guarda
  `payload.link` (slug, etiqueta, primer mensaje, curso, programa, sede); `classifyProspectia` lo clasifica como «Enlace MALI
  ONE» con la Fuente y Campaña del enlace. Curso y sede pasan al ciclo.
- Anura: `AnuraIngestService.newCallerArrival`. Llamada entrante sin ciclo abierto y atendida por un asesor de Educación →
  `ingestCapture` con `sourceChannel: 'anura'` («Directo · Llamada», detalle el número marcado).
- Reporte: `GET /api/crm-educacion/captacion/report` y la opción «Leads y ventas por Fuente» del menú de herramientas (reemplaza
  la pestaña vacía «Campañas»). Se quitó un `TabsContent` vacío de la pestaña retirada de vínculos.

## [2026-12-15] — solo ONE asigna y reconoce enlaces (local, sin commit)

- ONE: `keepPreviousAdvisor` en `educacion-channel-apply.service.ts`. Un ciclo nuevo creado por una llegada de mali-whatsapp, sin
  asesor, toma el del ciclo más reciente de la persona si está en el directorio de asesores para esa línea (origen
  `asesor_anterior`, actor «MALI ONE»).
- ONE: el catálogo de enlaces de la captación trae curso, programa y sede; la llegada reconocida por ONE los guarda y pasa curso y
  sede al ciclo.
- mali-whatsapp: los ciclos nacen sin asesor (`recordEntry` y «abrir nuevo» en `reviewEntry`) y el webhook no reconoce enlaces de
  ONE en Educación.

## [2026-12-15] — limpieza: autoridad comercial, Bandeja anterior y vinculación (local, sin commit)

- ONE: se retira `commercialAuthority` del código (la columna queda, todos los ciclos valen `one`), los endpoints
  `commercial-authority` (pantalla e `/internal`), `bandeja` y `bandeja/:id` con `EducacionBandejaService`, la pestaña «Bandeja
  anterior», la vinculación en cascada (`linkNew`, `reconcile/wa-links`, `wa-links/*`) y la pestaña «Vínculos por revisar» con su
  botón «Con conflictos» en la cola.
- mali-whatsapp: se retira `logCommercialAuthorityOnce` (`leads/mali-one-channel-event.service.ts`).

## [2026-12-15] — la ficha web deja de copiarse a mali-whatsapp (local, sin commit)

- `EducacionLeadsService.createLead` ya no llama a mali-whatsapp (`/api/crm/origins`) y guarda `waStatus = 'skipped'`. Se
  retiran `syncEducacionLead*` del cliente de mali-whatsapp, el reintento y `POST widgets/educacion/leads/retry-wa-sync`.
  Las columnas `waStatus` y `waError` se conservan. Cierra la fase 5.

## [2026-12-15] — la cola deja de leer ciclos de mali-whatsapp (publicado)

- Se retiran las filas leídas al vuelo (`readStandaloneWa`, `getStandaloneWaDetail`, `waQueueItem`): la cola, los filtros y la
  lista de asesores solo leen ciclos de ONE. El «no leído» de un ciclo de mali-whatsapp sin ciclo en ONE se marca por contacto
  en los ciclos abiertos de la persona. `wa-cycle-<id>` abre el ciclo de ONE enlazado.
- Un ciclo abierto de mali-whatsapp sin llegada (botón «Iniciar ciclo») entra a ONE como llegada de «Registro del asesor» al recibir
  `education.cycle.insert/update` (`applyWaCycleEvent` en `educacion-channel-apply.service.ts`). Espera 2 minutos a la llegada
  y deja de reintentar al día si mali-whatsapp no muestra el ciclo.

## [2026-12-15] — documentación unificada

- La documentación pasa a tres archivos: `crm-educacion.md` (estado del flujo y pendientes), `crm-educacion/negocio.md`
  (reglas) y `crm-educacion/tecnico.md` (código, integraciones y operación). Reemplazan a `modelo-operativo`,
  `acuerdos-de-trabajo`, `propuesta-origen-leads`, `fase-3-traspaso`, `handoff-sincronizacion-etapas`,
  `notas-implementacion-local`, `plan-implementacion-cursor`, `checklist-ratificacion`, `crm-educacion-roles`,
  `-cutover`, `-crm-consumers`, `-mini-equivalencia` y `-ventana-6h-freeze`, que siguen en el historial de git. Donde se
  contradecían, quedó la decisión más reciente (catálogo de 10 etapas, Venta exitosa solo por Caja, reparto por turnos apagado).

## [2026-12-14] — fase 5: ONE dueño del ciclo (ONE `dd6d6b1`, mali-whatsapp `e6b42ef`)

- mali-whatsapp apaga sus vencimientos; ONE reparte los ciclos sin asesor («por carga» y «equitativo»).
- Asesor solo lo cambia el coordinador; mali-whatsapp rechaza Pago reportado y Venta exitosa a mano; supervisores sin
  `conversations.assign`.
- Bloque «En MALI ONE» (solo lectura) en la cabecera del chat de mali-whatsapp, con «Abrir ficha en ONE».
- `createMany(..., skipDuplicates)` al guardar la conversación de una llegada (choque entre `api` y `api-worker`).

## [2026-12-13] — fases 3 y 4 publicadas (ONE `3ce08c6`, mali-whatsapp `5a77e73`)

- Evento `education.lead.arrival`: cada llegada de mali-whatsapp crea o une su ciclo en ONE con captación; ONE reconoce los
  enlaces en el primer mensaje; la conversación se guarda por `conversation_id`.
- Migración histórica: 21.188 de 21.253 ciclos con ciclo en ONE; 12.448 cerrados por inactividad, 1.350 ya cerrados,
  4.414 abiertos (41 en Pago reportado). Ventas de mali-whatsapp entran en «Pago reportado» hasta que Caja confirme.
- Arreglo de la ficha en blanco al abrir un ciclo con llegadas.

## [2026-12-12 y 13] — fase 2: captación (ONE `534e204`)

- Llegadas (`EducacionCapture`) con Fuente, Medio, Campaña y Detalle; captación copiada al ciclo; lista editable de Fuentes;
  Fuente y Campaña en los enlaces; 8.835 ciclos de producción clasificados. Familia y participantes. Flujo de pago con
  reporte sin operación, observación de Caja y depósito compartido.

## [2026-12-10 y 11] — etapas, asesor y toques

- Catálogo de 10 etapas; ONE arbitra la etapa y el asesor que escriben mali-whatsapp y Prospectia, y los reenvía.
- Toques por canal y día, Sin respuesta tras el 8.º, Inactividad a 30/60 días, «Para reasignar» a los 3 días.
- Webhook de Prospectia, importación incremental por actividad, avisos inmediatos (pg_notify) y cola en vivo (SSE).

## [Unreleased]

- Checklist de ratificación `crm-educacion/checklist-ratificacion.md`: as-is vs
  to-be, decisiones abiertas (X/cliente/habilitación), 5 ejemplos, roles, y
  diagrama Mermaid del modelo ideal. Producto se redirige solo vía modelo operativo.

- Jerarquía documental: `crm-educacion/modelo-operativo.md` es la **única fuente
  de verdad de negocio** (ruta interés→cliente). `crm-educacion.md` = técnico +
  transición; su sección larga y los permisos finos de roles pasan a **anexo no
  ratificado** (no segunda política). Vocabulario: **lead** / ciclo del lead;
  `EducacionOpportunity` sigue como nombre técnico.

- Modelo operativo: herramientas, entidades mínimas, recorrido, ejemplo Ana,
  prioridades (ratificar → 5 ejemplos → mapear código → un recorrido → recién
  anexos/UI). X, cliente e intereses simultáneos abiertos a propósito.

- Anexo de propuestas (no ratificadas): precisiones de X, cierre preventa vs cobro,
  matices pago/postventa y permisos por acción. Sin cambios de comportamiento.

- Orden CRM Educación (cierre plan): widget/manual → oportunidad ONE; Prospectia setea `prospectiaContactId`+`phones`; Anura match Person/Opportunity sin abrir ciclo solo; `GET /commercial-stages` + `wa_channels_pending`; ficha con flujo Venta, SLA strip (proxy WA), deep-links; Historial replegado a Herramientas; laterales Llamadas/Pagos/Contactos.
- Orden CRM Educación: modelo medios/flujos en docs; `commercialAuthority` + `phones`/`prospectiaContactId` en hub Persona/Oportunidad; API `GET /bandeja` + ficha; UI pestaña **Bandeja** (default) con timeline Anura/etapa ONE; laterales Llamadas/Pagos/Contactos WA/Herramientas. Principio: asesor WA no nota relocate del dato.
- Associate pagos: `Autorizada` / `authorized` / `processing` cierran ciclo (`settlementKind: authorized` + obs); `Por pagar` / pending / mediation siguen sin cerrar. Caja valida liquidación antes de postventa.
- Anura → actividades CRM: cliente CDRs + import 24h (match ciclo WA por teléfono); UI recientes + botón import. Spike con `ANURA_REFRESH_TOKEN`.
- Anura: contrato real documentado (`docs/anura-contract.md`); `EducacionCrmActivity.payload` guarda el CDR completo; UI resume agente/persona/teléfono/segundos (billSeconds). `calledName` ≠ persona.
- Anura webhook: `POST /api/crm-educacion/webhooks/anura` + `ANURA_WEBHOOK_SECRET` (Bearer). No depende del refresh token; trigger END → misma tabla de actividades.
- Inbox Prospectia en fuente: Web / WA CA / WA EP / WA XP (`enrichment.inbox`, `prospectia_inbox`).
- Prospectia-first: `cameWithInbound` = hay conversación Chatwoot; solo contacto no mira mali-whatsapp; `linked_wa` aparte; link-cycle no pisa el flag.
- Badge binario Prospectia · Meta: attrs `ctwa_*` → `fromMeta` / `sourceLabel` + badge en Historial y Solo contacto.
- Prospectia solo en ONE: check/ingest/import nativos; se quitó match/sync proxy a WA y el botón «Match Prospectia (WA)». WA solo `link-cycle` al inbound.
- Prospectia como medio de ingreso (ONE): `EducacionPerson` / `EducacionOpportunity` / poller; import manual; Historial + Solo contacto. Solo env nueva: `PROSPECTIA_API_ACCESS_TOKEN`.
- Enriquecimiento Prospectia (Chatwoot) desde API live: etiquetas→`prospectiaStatus`/`stageSlug`, attrs→`interestCourse`/`leadScore`, assignee→`advisorEmail`; payload `{ contact, conversation, enrichment }`. Contrato: [prospectia-contract.md](./prospectia-contract.md).
- Revalidación live contratos Chatwoot (2026-11-18): 16/16 labels; shapes `agents`/`custom_attribute_definitions` = array raíz; `lead_scoring`/`categoria` en payload conversación aunque no siempre en definiciones; fallback `contact.last_lead_scoring`.
- Option A: `venta_exitosa` no cierra ciclo; cierre por pago positivo / sin pago / pérdida. Columna **Pago** (`payment_link` desde `EducacionSale`) en Oportunidades. Associate: positivo / en_proceso (+obs) / negativo (rechazo). Internal `GET sales/by-cycle/:id` para WA.
- F0: docs destino/roles; inventario consumidores; sync widget `area=educacion`+categoría; retry WA; higiene attrs.
- F1: `stale` / `solo_contacto`; Historial; UI Promesa fecha / Perdido motivo.
- F2: actividades UI + API; spike Anura; asesor ≠ chat documentado.
- F3: venta/aplicaciones; lookup+associate (ONE + proxy WA `/api/leads/payments/*`); apply/reverse Caja; internal service token.
- F4 scaffolding: `commercial-authority`, `EducacionChannelEvent`, doc cutover (mensajería intacta).
- F5: boleteo OBS→boleteado + matrícula ref en UI Pagos.
- Apagar Sheets: `EDUCACION_LEADS_SHEETS_ENABLED=false` cuando baste.
- RQs pendientes: ver «Requerimientos Educación» en crm-educacion.md

## [2026-11-05] — baseline documental

Reorganización de la documentación por módulo. Contenido consolidado desde el código y la documentación previa del módulo.

- CRM sobre ciclos WA; widget leads → EducacionLead → WhatsApp (+ Sheets opcional).
- Estados de inscripción documentados; catálogo administrable en ONE.
