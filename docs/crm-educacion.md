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
| 2. Asignación | ONE reparte los ciclos sin asesor («por carga» o «equitativo»); un asesor por lead; «Para reasignar» a los 3 días | **Hecho** (fase 5). Falta encender los roles |
| 3. Negociación | Toques por canal y día, etapas automáticas, observación con fecha, Pendientes, cierres por Sin respuesta e Inactividad, etapa sincronizada con mali-whatsapp y Prospectia, bloque «En MALI ONE» junto al chat | **Hecho** (fase 5). Quedan dos piezas de limpieza |
| 4. Venta | Promesa de compra → el asesor reporta el pago con datos mínimos → Pago reportado | **Hecho** |
| 5. Validación | Caja aplica la operación de Treasury (o «sin operación»), registra el comprobante y cierra en Venta exitosa; puede observar; depósitos compartidos | **Hecho**. Falta el rol de Caja |
| 6. Postventa | Comprobante («boleteado») y matrícula | Comprobante **hecho**; matrícula **sin construir** |

La fase 5 está en los commits del 14/12 (ONE `dd6d6b1`, mali-whatsapp `e6b42ef`). Confirmar que ya se publicó; si no, se publica
primero ONE y después mali-whatsapp (ver [técnico §9](./crm-educacion/tecnico.md#9-publicar)).

## Lo que falta para cerrar el flujo

En orden. Cada bloque se puede publicar solo.

### 1. Terminar la fase 5 (ONE deja de leer ciclos de mali-whatsapp)

- **Retirar las filas leídas al vuelo: hecho en local el 15/12, sin commit.** La cola, los filtros y la lista de asesores
  solo leen ciclos de ONE (`educacion-cycle.service.ts`). El chat sin leer de un ciclo de mali-whatsapp que no tiene ciclo en ONE
  marca por contacto los ciclos abiertos de esa persona. Un enlace viejo `wa-cycle-<id>` abre el ciclo de ONE enlazado. Probado
  con una copia de producción del 15/12: 68 ciclos de mali-whatsapp sin ciclo en ONE, 17 abiertos, todos con ficha en ONE.
- **Ciclos sin llegada: hecho en local el 15/12, sin commit.** «Iniciar atención / Tomar lead» de mali-whatsapp
  (`startAttention`) abre un ciclo sin registrar llegada. Ahora ONE, al recibir el aviso de un ciclo abierto que no conoce y que
  nunca tuvo llegada, lo trata como una llegada con Medio «Registro del asesor» y detalle «Iniciar atención en mali-whatsapp»:
  crea el ciclo o lo une al ciclo abierto de la persona, como cualquier llegada. Espera 2 minutos por si la llegada viene detrás.
  Probado con la copia de producción: el ciclo 21548 quedó abierto en ONE y el 21331 se unió al ciclo abierto de su persona.
- **Al publicar estos dos cambios:** los avisos de los ciclos 21331 (13/12) y 21548 (15/12) ya se procesaron en producción y no se
  repiten solos. El ciclo se crea en ONE con el próximo cambio de etapa en mali-whatsapp, o volviendo a marcar esos avisos como
  pendientes (`processedAt = null` en `EducacionChannelEvent`, escritura en producción que hay que autorizar).
- **Dejar de copiar la ficha web a mali-whatsapp** (`syncEducacionLead*` en `widgets/educacion/educacion-leads.service.ts`).
  Antes: decidir si los asesores usan esa copia para escribir primero y, si es así, que ONE pida la bienvenida a mali-whatsapp y
  enlace esa conversación al ciclo.

### 2. Encender los roles (regla final de asignación)

- Definir quién es coordinador y quién es Caja, y encender `EDUCACION_ROLES_ACTIVE`.
- Cerrar lo que hoy está abierto a todos: «Ver como», ver ciclos ajenos, familia y participante sin revisión en el servidor,
  validar pagos sin rol de Caja, y reasignar asesor limitado solo en pantalla.
- Al final, quitar «Tomar lead» de mali-whatsapp: cada asesor ve solo lo que el coordinador le asignó.

### 3. Postventa: matrícula

- Decidir quién registra la matrícula y qué la habilita (pago, datos, sin observaciones).
- Usar los campos que ya existen en la venta (`enrollmentRef`, `enrollmentAt`), que hoy nadie escribe.

### 4. Captación: lo que la propuesta pidió y aún no existe

- Reconocer los enlaces de ONE en el primer mensaje de Prospectia (etiquetas prospectia y literatura-infantil).
- Que una llamada de Anura de alguien nuevo cree una llegada «Directo · Llamada».
- Reporte simple de leads, ventas y monto por Fuente y por Campaña.
- Confirmaciones de marketing (pauta detenida en noviembre, formularios de Meta, enlaces de TikTok). Ver
  [negocio §10](./crm-educacion/negocio.md#10-decisiones-pendientes).

### 5. Limpieza técnica (no cambia el comportamiento)

- Retirar `commercialAuthority` (29 usos en ONE), `COMMERCIAL_AUTHORITY` y el endpoint `commercial-authority`.
- Retirar el reconocimiento de enlaces y la asignación automática de mali-whatsapp; dejar su tabla de ciclos como copia de lectura.
- Retirar la vinculación ONE ↔ mali-whatsapp y «Vínculos por revisar» cuando ya no haya ciclos dobles.

### 6. Decisiones de negocio abiertas

- Observación como lista cerrada por etapa.
- Ratificar las reglas con asesor, coordinador y Caja con los cinco casos de [negocio §10](./crm-educacion/negocio.md#10-decisiones-pendientes).

## Fuera de este cierre

Pedidos del backlog de noviembre (hoja de RQs) que no forman parte del flujo y quedan para después: SLA de primera respuesta y su
reporte (RQ0020–21), REMARKETING (RQ0022), correos a agentes y prospectos (RQ0019), dashboard de KPIs (RQ0024), comisiones
(RQ0026), cruce multi-agente (RQ0029) y facturación con campos obligatorios. El pago Niubiz hacia SIGE (RQ0005) es otro
producto. El espejo en Google Sheets de la ficha web está apagado (`EDUCACION_LEADS_SHEETS_ENABLED=false`).
