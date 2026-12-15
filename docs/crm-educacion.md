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
| 2. Asignación | ONE reparte los ciclos sin asesor («por carga» o «equitativo»); un asesor por persona y programa; «Para reasignar» a los 3 días | **Hecho** (fase 5). Falta encender los roles |
| 3. Negociación | Toques por canal y día, etapas automáticas, observación con fecha, Pendientes, cierres por Sin respuesta e Inactividad, etapa sincronizada con mali-whatsapp y Prospectia, bloque «En MALI ONE» junto al chat | **Hecho** (fase 5, cerrada el 15/12) |
| 4. Venta | Promesa de compra → el asesor reporta el pago con datos mínimos → Pago reportado | **Hecho** |
| 5. Validación | Caja aplica la operación de Treasury (o «sin operación»), registra el comprobante y cierra en Venta exitosa; puede observar; depósitos compartidos | **Hecho**. Falta el rol de Caja |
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

### 2. Encender los roles (regla final de asignación)

- Definir quién es coordinador y quién es Caja, y encender `EDUCACION_ROLES_ACTIVE`.
- Cerrar lo que hoy está abierto a todos: «Ver como», ver ciclos ajenos, familia y participante sin revisión en el servidor,
  validar pagos sin rol de Caja, y reasignar asesor limitado solo en pantalla.
- En local, WhatsApp ya no toma leads por lectura, respuesta o asignación desde el chat. La cobertura conserva al titular.

### 2b. Titulares inconsistentes ONE ↔ WhatsApp (local, sin commit ni prod)

- Auditoría del 15/12: 489 ciclos con titular distinto; 189 sincronizables (146 ONE→WhatsApp + 43 reconocimiento
  WhatsApp→ONE) y el resto a coordinación.
- **Hecho en local:** bandeja Coordinador → «Titulares» (`GET/POST /api/crm-educacion/owner-review*`) con permiso real
  `crm_educacion_coordinator`/admin; lote cerrado de 189 huellas con `POST owner-review/batch` (`dry_run` primero);
  la conciliación antigua ya no escribe asesores (`reconcile/wa-advisors` solo planifica y exige la bandeja).
- **Pendiente de autorización:** aplicar el lote en el entorno acordado (`dry_run: false`). No se tocó producción.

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

## Fuera de este cierre

Pedidos del backlog de noviembre (hoja de RQs) que no forman parte del flujo y quedan para después: SLA de primera respuesta y su
reporte (RQ0020–21), REMARKETING (RQ0022), correos a agentes y prospectos (RQ0019), dashboard de KPIs (RQ0024), comisiones
(RQ0026), cruce multi-agente (RQ0029) y facturación con campos obligatorios. El pago Niubiz hacia SIGE (RQ0005) es otro
producto. El espejo en Google Sheets de la ficha web está apagado (`EDUCACION_LEADS_SHEETS_ENABLED=false`).
