# CRM Educación (crm-educacion)

> Changelog: [crm-educacion-CHANGELOG.md](./crm-educacion-CHANGELOG.md) · Índice: [README.md](./README.md)

MALI ONE es el único CRM de Educación: personas, familias, ciclos, captación, asesor, etapa, venta y Caja. mali-whatsapp,
Prospectia y Anura reciben leads y alojan las conversaciones; avisan a ONE y no deciden.

| Documento | Para qué |
| --- | --- |
| Este archivo | Estado del flujo completo y lo que falta para cerrarlo |
| [crm-educacion/negocio.md](./crm-educacion/negocio.md) | Reglas: vocabulario, captación, etapas, asignación, venta, Caja y postventa |
| [crm-educacion/tecnico.md](./crm-educacion/tecnico.md) | Código, integraciones, datos, publicación, producción y pruebas |
| [prospectia-contract.md](./prospectia-contract.md) · [anura-contract.md](./anura-contract.md) | Contratos de las API externas |

Estado al 15 de diciembre de 2026. Ruta en la web: `/admin/crm-educacion`.

## El flujo y su estado

| Tramo | Qué pasa | Estado |
| --- | --- | --- |
| 1. Captación | Cada llegada (formulario, anuncio, botón, enlace, mensaje, ficha web, Prospectia, registro, importación) crea o une un ciclo en ONE con Fuente, Medio y Campaña | **Hecho y en producción** (fases 2 a 4, 13/12). Los 21.253 ciclos de mali-whatsapp ya están en ONE |
| 2. Asignación | ONE reparte los ciclos sin asesor («por carga» o «equitativo»); un asesor por persona y programa; «Para reasignar» a los 3 días | **Hecho** (fase 5). Roles encendidos en local (18/12) |
| 3. Negociación | Toques por canal y día, etapas automáticas, observación con fecha, Pendientes, cierres por Sin respuesta e Inactividad, etapa sincronizada con mali-whatsapp y Prospectia, bloque «En MALI ONE» junto al chat | **Hecho** (fase 5, cerrada el 15/12) |
| 4. Venta | Promesa de compra → el asesor reporta el pago con datos mínimos → Pago reportado | **Hecho** |
| 5. Validación | Caja aplica la operación de Treasury (o «sin operación»), registra el comprobante y cierra en Venta exitosa; puede observar; depósitos compartidos | **Hecho**. Rol Cajero en local (18/12) |
| 6. Postventa | Comprobante («boleteado») y matrícula | Comprobante **hecho**; matrícula **sin construir** |

La fase 5 está publicada salvo la ficha web sin copia a mali-whatsapp (en local). Para publicar, ver
[técnico §9](./crm-educacion/tecnico.md#9-publicar).

## Lo que falta para cerrar el flujo

En orden. Cada bloque se puede publicar solo.

### 1. Fase 5 (ONE deja de leer ciclos de mali-whatsapp): cerrada

- **Hecho y publicado el 15/12:** la cola, los filtros y la lista de asesores solo leen ciclos de ONE
  (`educacion-cycle.service.ts`). El chat sin leer de un ciclo de mali-whatsapp sin ciclo en ONE marca por contacto los ciclos
  abiertos de esa persona, y un enlace viejo `wa-cycle-<id>` abre el ciclo de ONE enlazado. Un ciclo abierto en mali-whatsapp
  sin llegada (botón «Iniciar ciclo») entra a ONE como llegada de «Registro del asesor» (`applyWaCycleEvent`). El ciclo 21548, que
  quedó fuera antes de publicar, se creó en producción volviendo a procesar su aviso (autorizado).
- **Ficha web sin copia a mali-whatsapp: hecho en local el 15/12, sin commit.** La ficha solo crea el ciclo en ONE
  (`waStatus = 'skipped'`); se retiraron `syncEducacionLead*`, el reintento y `POST widgets/educacion/leads/retry-wa-sync`. En
  60 días, de 609 fichas web, un asesor escribió primero por mali-whatsapp en 3 y un envío masivo llegó primero en 10: eso ya no
  es posible para quien no escribió. Si la persona escribe, mali-whatsapp crea el contacto y su llegada se une al ciclo de ONE.

### 2. Roles (regla final de asignación): hecho en local el 18/12, sin publicar

- El rol viene de mali-whatsapp y decide la vista: asesor, su bandeja; cajero, Caja; los demás, las tres. El servidor lo revisa en cada ruta
  ([técnico](./crm-educacion/tecnico.md), `educacion-role.guard.ts`).
- Rol y equipo se cambian en Coordinador → «Asesores disponibles» o en mali-whatsapp, y quedan iguales en los dos.
- **Publicar primero mali-whatsapp y después ONE.** Hasta que ONE lea a las personas por primera vez, solo entran los administradores.
- **Antes de publicar:** repartir los chats sin asesor (los asesores dejan de verlos) y dar rol a quien no lo tenga.
- WhatsApp no toma leads por lectura, respuesta o plantilla. Puente hasta el corte: el coordinador (lista completa) y el asesor
  (solo claim si está libre) pueden asignar desde el chat; la escritura va a ONE y sync de vuelta. Tras el corte se puede apagar
  el claim o el picker si la cola de ONE es la única UI.

### 2b. Titulares inconsistentes ONE ↔ WhatsApp (local, sin commit ni prod)

- Auditoría del 15/12: 489 ciclos con titular distinto; 189 sincronizables (146 ONE→WhatsApp + 43 reconocimiento
  WhatsApp→ONE) y el resto a coordinación.
- **Hecho en local:** bandeja Coordinador → «Conflictos», con decisión individual o masiva (`GET/POST /api/crm-educacion/owner-review*`) con permiso real
  `crm_educacion_coordinator`/admin; lote cerrado de 189 huellas con `POST owner-review/batch` (`dry_run` primero);
  la conciliación antigua ya no escribe asesores (`reconcile/wa-advisors` solo planifica y exige la bandeja).
- **Pendiente de autorización:** aplicar el lote en el entorno acordado (`dry_run: false`). No se tocó producción.

### 2c. Asignar desde el chat: «Ciclo no encontrado» y «El ciclo está cerrado» (local, sin commit ni prod, 18/12)

- Producción el 18/12: de 17.063 ciclos abiertos en mali-whatsapp, 12.334 están cerrados en ONE, todos por la migración
  (Inactividad), y 18 no tienen ciclo propio en ONE (17 se unieron a otro ciclo de la persona; el 18869 nunca llegó).
- **Hecho en local:** ONE encuentra el ciclo unido por la captura de la llegada (`opportunityIdForWaCycle`); asignar desde el
  chat un cierre de la migración lo reabre; un mensaje en vivo que llega junto al aviso histórico reabre el ciclo.
- **Pendiente:** publicar; luego correr `apps/api/prisma/scripts/crm-educacion-reabrir-migracion-2026-12-18.sql` (ensayo y
  después `-v aplicar=1`) para los 3 que ya tuvieron actividad después del cierre, entre ellos Valeria. El ciclo WA 18869
  (pago reportado, sin programa) se revisa a mano.

### 2e. Fichas repetidas (local, sin commit ni prod, 18/12)

- **Hecho en local:** Coordinador → «Conflictos» une en una sola ficha a quien entró por dos líneas o formularios, y el
  pago se bloquea mientras no se decida. Reglas: [negocio](./crm-educacion/negocio.md#una-sola-ficha-por-persona).
- **Pendiente:** publicar ONE (migración `20261218220000_educacion_fichas_unidas`) y después mali-whatsapp. Primer caso real:
  ciclos WA 21889 y 21942.
- **Pendiente:** correr en producción `crm-educacion-wa-program-backfill.js`: el 18/12 había 4.800 ciclos abiertos sin
  `waProgram`, y sin él ONE no sabe que un ciclo es de zona al elegir asesor.

### 2f. Cambio de equipo del asesor (local, sin commit ni prod, 18/12)

- **Hecho en local:** quien cambia de equipo (CA/EP) termina lo que tiene en curso, no recibe nada nuevo de lo que dejó y lo no
  trabajado pasa a «Para reasignar». Reglas: [negocio](./crm-educacion/negocio.md#cambio-de-equipo-o-baja-del-asesor).
  mali-whatsapp guarda lo que dejó (`user_category_exits`) y le deja abrir solo los chats de sus ciclos abiertos ahí. ONE exige la
  línea del chat al elegir asesor, confirma el cambio de equipo con un resumen y reasigna en grupo desde «Para reasignar».
- **Probado en local:** pruebas de ONE y mali-whatsapp; en el navegador, cambio de equipo, reasignación en grupo con fallos y lista
  de «Reasignar». El chat en curso, el cerrado y la línea excluida se comprobaron con las funciones de acceso de mali-whatsapp
  (la API local corre sin login).
- **Pendiente:** publicar primero mali-whatsapp (migración `20261218210000_user_category_exits`, que registra a kbaumann en
  salida de CA) y después ONE (migración `20261218230000_educacion_member_exit_categories`).
- **Pendiente, para aprobar en producción (preparado, no ejecutado):**
  - 88 leads de CA por contactar de kbaumann: antes revisar cuáles ya tuvieron respuesta nuestra; con la migración salen en
    «Para reasignar».
  - kbaumann queda solo con EP (confirmado por el dueño el 18/12): en mali-whatsapp, editar su usuario y quitarle «Centro y
    Este» (sede de CA) y General. Al guardar, mali-whatsapp registra su salida de esos dos y sus leads de General por
    contactar pasan a «Para reasignar» en ONE; los de Centro ya entran en la salida de CA.
  - 32 de La Molina de asesordeadmision2 para ezurita (reasignar en grupo filtrando por asesor y línea).
  - 16 de la línea General asignados a quien no tiene General.
  - Unos 137 ciclos con asesor distinto en ONE y WA: se resuelven en Conflictos.
  - Correr `crm-educacion-wa-program-backfill.js` (4.754 ciclos abiertos sin sede guardada).

### 2d. Buscadores y vistas en vivo (local, sin commit ni prod, 18/12)

- **Hecho en local:** todas las listas del CRM buscan por nombre, DNI, teléfono, correo, alumno, curso y sede, sin tildes; Caja y
  Conflictos se actualizan solos.
- **Pendiente:** publicar ONE y mali-whatsapp juntos, cada uno con su migración de búsqueda (`educacion_search_text` y
  `contact_search_text`). Reescriben las tablas de personas, ciclos, ventas y contactos: aplicarlas fuera de horario.
- En Llamadas, si la página trae números sin persona en ONE, sus nombres se piden a mali-whatsapp y puede tardar 1–2 s.

### 3. Postventa: matrícula

- Decidir quién registra la matrícula y qué la habilita (pago, datos, sin observaciones).
- Usar los campos que ya existen en la venta (`enrollmentRef`, `enrollmentAt`), que hoy nadie escribe.

### 4. Captación: lo que la propuesta pidió y aún no existe

- **Hecho en local el 15/12, sin commit:**
  - Prospectia: al crear un ciclo, ONE lee el primer mensaje de la persona y reconoce el enlace de ONE (Medio «Enlace MALI
    ONE», con la Fuente, la Campaña, el curso y la sede del enlace). No se pudo probar contra Prospectia en local (sin
    credenciales); solo con pruebas.
  - Anura: una llamada entrante de alguien sin ciclo abierto crea una llegada «Directo · Llamada» si la atendió un asesor de
    Educación, y el ciclo queda con ese asesor. Una llamada al número central que no atendió un asesor de Educación no crea
    nada (el central recibe llamadas de todas las áreas).
  - Reporte «Leads y ventas por Fuente» en Herramientas del CRM: leads, ventas, conversión y monto por Fuente y Campaña, en
    un rango de días de captación.
- **Hecho en local el 18/12, sin commit (fase 1 de la ficha nueva):**
  - Herramientas del CRM: sale «Pagos y Caja» (se atiende en la Bandeja); Llamadas queda solo con la lista de Anura, sin
    Categoría ni «Registrar actividad manual» (lo cubren los toques); «Importación e historial» pasa a «Historial de
    captaciones», sin el botón «Ingestar Prospectia» (la sincronización corre sola).
  - Códigos de cursos del Generador y sede por línea de WhatsApp ([negocio §4](./crm-educacion/negocio.md#4-captación)).
  - Fase 2: ofertas vigentes de Cursos de Arte copiadas de SIGE cada 15 minutos (2.401 en local) e interruptor «En CRM»
    para Extensión Profesional. Las variables `SIGE_MYSQL_*` ya están en producción; falta comprobar ahí la copia.
  - Fase 3a: «Reportar pago» es un modal en 4 pasos (Alumno, Qué compra, Pago, Resumen) y las 3 etapas de la ficha se
    ven como semáforo. El alumno se elige con tarjetas y guarda tipo de documento, género y dirección. Cursos de Arte se
    venden desde las ofertas de SIGE (sede → período → curso → horario, sin vacantes = no se elige); Extensión
    Profesional, desde lo encendido «En CRM». El reporte lleva boleta o factura (RUC y razón social) y anotaciones para
    Caja; Caja los ve en el detalle. Ver [negocio §7](./crm-educacion/negocio.md#7-de-la-promesa-a-la-venta).
  - Fase 3b: carrito (varios horarios de SIGE de una misma sede en un pago; Caja confirma todos y queda un ítem de venta
    por curso), el reporte guarda su alumno y la pestaña Familia pasa a «Alumnos y pagos» con cada pago (En Caja,
    Observado, Validado), su boleta o factura y sus cursos, también para clientes sin familia. El precio por curso no se
    pide: el importe de la venta se reparte en partes iguales entre sus cursos.
  - Fase 4: la bandeja es una fila por cliente, con su ciclo más urgente; Pendientes, Activos y Cerrados cuentan clientes
    (Cerrados: sin ningún ciclo abierto en esa cartera). La ficha es del cliente: una tarjeta por ciclo abierto y «Historial
    de ciclos (N)» con los cerrados, también los de otro asesor. El Tablero sigue por ciclo. El cliente que
    vuelve con su ciclo cerrado ya abría un ciclo nuevo en Por contactar ([negocio §4](./crm-educacion/negocio.md#4-captación)).
  - Fase 5: en Caja cada pago se abre en un modal (botón «Validar» o «Ver», o clic en la fila). Lo que no
    cuadra ya no tiene sección aparte: lo tiene el asesor en Pendientes («Completar pago» o «Confirmar si pagó») y
    Caja lo ve en «Observados». En la ficha elige «Sí pagó: reportar» (reabre el ciclo si estaba cerrado) o «No pagó» con
    motivo. Los fallos de datos que nadie puede corregir salen en Herramientas del CRM, solo si hay alguno. Caja no abre fichas.
    «Revisión de reingresos» salió de Coordinador: mali-whatsapp ya no marca conflictos (ciclo cerrado → ciclo nuevo;
    abierto → sigue el mismo). «Herramientas del CRM» solo aparece en la vista Coordinador. La fecha de boleteo la pone el sistema al validar: se ve
    como «Boleteado …» y va en «Copiar datos»; la fecha de pago sin Treasury parte de la del reporte.
  - Ajustes de «Reportar pago»: «+ Nuevo alumno» pide los mismos datos que el cliente (Caja boletea con los del
    alumno); en «Qué compra» los períodos son casillas y se pueden marcar varios; al corregir un pago observado el
    carrito vuelve con los horarios reportados (mismo curso y horario de SIGE, si siguen con vacantes). En mali-whatsapp
    el asesor asignado al ciclo ya ve «Reportar pago» (estado, imágenes del chat) y el panel de ONE sin el permiso de
    leads (ver `LEADS-CHANGELOG.md` de mali-whatsapp).
  - Datos del alumno nivelados entre ONE y mali-whatsapp, aviso si el documento ya tiene ficha y envío de los datos del
    cliente a su contacto de WhatsApp cuando él mismo es el alumno ([negocio §7](./crm-educacion/negocio.md#7-de-la-promesa-a-la-venta)).
    **Publicar los dos repos a la vez.** Falta: varios alumnos en un solo «Reportar pago».
- Confirmaciones de marketing (pauta detenida en noviembre, formularios de Meta, enlaces de TikTok). Ver
  [negocio §10](./crm-educacion/negocio.md#10-decisiones-pendientes).

### 5. Limpieza técnica (no cambia el comportamiento)

- **Hecho en local el 15/12, sin commit:** se retiraron `commercialAuthority` del código (los 27.383 ciclos de producción
  valían `one`; la columna se conserva), los endpoints `commercial-authority` y la llamada de mali-whatsapp que solo los
  registraba en su log. También la «Bandeja anterior» (solo se abría por URL y leía ciclos de mali-whatsapp en vivo) y la
  vinculación ONE ↔ mali-whatsapp con «Vínculos por revisar»: con la copia de producción no había nada que vincular ni que
  revisar, y una llegada que se une a un ciclo de ONE ya le pone el vínculo.
- **Hecho en local el 15/12, sin commit:** mali-whatsapp ya no hereda el asesor del ciclo anterior ni el del chat (pasaba en 140
  de 2.901 ciclos en 30 días). Ahora ONE, cuando una llegada crea un ciclo nuevo sin asesor, le pone el asesor del ciclo más
  reciente habilitado de la persona en ese mismo programa; si no, el ciclo espera el reparto. En Educación, mali-whatsapp ya no
  reconoce los enlaces de ONE (PAM sí): los reconoce ONE con el primer mensaje y toma del enlace el curso, el programa y la sede.

### 6. Decisiones de negocio abiertas

- Observación como lista cerrada por etapa.
- Ratificar las reglas con asesor, coordinador y Caja con los cinco casos de [negocio §10](./crm-educacion/negocio.md#10-decisiones-pendientes).

## Pedidos de producto (16/12/2026) — plan, sin implementar

Investigación en ONE + mali-whatsapp. No borrar el progreso de arriba. Orden por oleadas; esfuerzo S/M/L/XL.

### Oleada A — UX lista/ficha y WhatsApp (rápido, poco acoplado)

| # | Pedido | Estado | Esfuerzo |
| --- | --- | --- | --- |
| 3 | Ficha sticky / scroll independiente en lista CRM | **Hecho en local (16/12, corregido):** lista `max-h`+`overflow-y-auto`; ficha `lg:sticky` + `max-h`+`overflow-y-auto` (el `max-h` solo en el grid no bastaba: scrolleaba la página) | **S** |
| 4 | Encabezado ONE en mali-whatsapp no tape el chat | **Hecho en local (16/12):** línea compacta `ONE · etapa · asesor` **dentro** del header (sin 3ª columna) | **M** |
| 5 | Fecha flotante al scrollear el chat (como WhatsApp) | **Hecho en local (16/12):** chip flotante según marcador de día visible | **S–M** |
| 2 | Botones «Añadir lead» vs «Añadir toque» | **Hecho en local (16/12):** lead con ficha al buscar; «Añadir toque» en Resumen (Actividad reciente) y pestaña Actividad (`can_assign`) | **S** |

**UI #3:** en desktop, `lg: sticky` en la columna de la ficha + `max-h`/`overflow-y-auto` en lista y ficha por separado (mismo grid de 2 columnas). En móvil, el diálogo a pantalla completa que ya existe.

**Tablero (16/12 local):** columnas con altura viewport y scroll vertical propio; tablero scrollea en horizontal; el buscador de la barra (mismo que Lista) filtra cards en todas las columnas; ficha al click en diálogo (sin sticky lateral).

**UI #4:** ONE en una línea del bloque de identidad del header (no tapa el chat ni abre columna).

### Oleada B — Disponibilidad y cobertura (coordinador)

| # | Pedido | Estado | Esfuerzo |
| --- | --- | --- | --- |
| 1 | Marcar asesores disponibles (días), excluir del reparto equitativo, redirigir mensajes si el titular no está | **Hecho local (16/12):** calendario por día `EducacionAdvisorAvailability`; UI Coordinador → Gestión; `distributeUnassigned` excluye ausencias; inbound WA auto-cubre con `nextActionOwnerEmail` (titular intacto) | **L–XL** |

**Decidido 16/12:** cobertura en **cola ONE + chat WA**; el titular **no cambia**. Disponibilidad por días manda el
reparto (turnos weekday+hora no se usan). Sin fila = disponible; `available=false` = ausente.

### Oleada C — Pagos, participantes y Caja (acoplados)

| # | Pedido | Estado | Esfuerzo |
| --- | --- | --- | --- |
| 6 | Ampliar medios «sin Treasury» | **Hecho local:** 12 medios; todos exigen N° de operación (API + UI ONE/WA) | **S** |
| 7 | Asociar pago + participantes pendientes (ONE + WA) | **Hecho local:** selección y alta de participante, catálogo y datos de boleta en ONE y WA. **UI 16/12:** un solo «Reportar pago» en ficha (lookup Tesorería + sin operación); sin CTA «Asociar» | **M** |
| 8 | Varios pagos en una ficha sin reemplazar | **Hecho local:** `EducacionPaymentReport`; Caja ve un ítem por reporte (`report_id`) | **L** |
| 9 | Caja observa → Pendientes antes de No leídos | **Hecho local:** `observacion_caja` primero en Pendientes (antes que no leídos) | **S** |
| 10 | Tras rechazo de caja, completar datos desde la ficha | **Hecho local:** banner + abre pestaña Pago con formulario | **S–M** |
| 11 | WA: adjuntar comprobante desde imagen → asociar pago; ver en Caja | **Hecho local:** copia por reporte en ONE, ampliación y descarga en Caja | **L** |
| 12 | Vista Cajero: tabs Por boletear / Boleteados / Observados / Todos; lista; copiar | **Hecho local:** tabla densa + tabs + copiar; reciente→antiguo; detalle en fila | **M** |

**UI #12:** tabla densa (filas) + filtros tipo pestaña; columnas copiables (nombre, doc, curso, horario, sede, importe, código). Detalle en fila expandida.

### Dependencias

- 6 → 7/8/11/12 (mismos catálogos de medio).
- 8 antes o con 11 (varios reportes + adjunto).
- 9 → 10 (prioridad en Pendientes + UI post-observación).
- 12 después de 8–9 si debe listar observados/boleteados reales.
- 1 independiente de pagos; 2–5 independientes entre sí y de Caja.

### Empezar YA si se dice «adelante»

**Oleada A** + **Oleada B (#1)** + **Oleada C (#6–#12)**: **hecho local.**

Archivos clave: ver [tecnico.md §13](./crm-educacion/tecnico.md#13-backlog-producto-1612).

## Fuera de este cierre

Pedidos del backlog de noviembre (hoja de RQs) que no forman parte del flujo y quedan para después: SLA de primera respuesta y su
reporte (RQ0020–21), REMARKETING (RQ0022), correos a agentes y prospectos (RQ0019), dashboard de KPIs (RQ0024), comisiones
(RQ0026), cruce multi-agente (RQ0029) y facturación con campos obligatorios. El pago Niubiz hacia SIGE (RQ0005) es otro
producto. El espejo en Google Sheets de la ficha web está apagado (`EDUCACION_LEADS_SHEETS_ENABLED=false`).
