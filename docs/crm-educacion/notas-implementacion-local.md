# Notas de implementación local · CRM Educación (5 fases)

Fecha: 4 de diciembre de 2026 (actualizado tras revisión). Trabajo en local; **sin commit / push / deploy**.

## Decisiones de negocio aplicadas

1. **Reasignación automática:** entre asesores de turno, conectados y disponibles, excluyendo al titular actual. Prioridad: menos tareas vencidas; desempate por rotación reciente. Si nadie elegible → el ciclo queda visible al coordinador (no se fuerza un titular inválido).
2. **Tres días sin fecha acordada:** el reloj corre desde que la acción queda del lado del equipo (`deadlineStartedAt`). Formulario/mensaje fuera de horario → desde la apertura del siguiente turno. Tarea con fecha pactada (`contacto_acordado`) → `deadlineStartedAt = nextActionAt` (desde su vencimiento).
3. **Inactividad `general`:** sin cierre automático 30/60 hasta clasificar como CA/EP. La regla de 8 intentos + 24 h sí aplica. (`INACTIVITY_DAYS` solo incluye `ca`/`ep`.)
4. **Varios ciclos / titulares:** consulta ligada a ciclo abierto → conserva ese asesor. Matrícula independiente con varios titulares históricos posibles → el coordinador elige una vez (no auto-elegir al azar). Continuidad por último `venta_exitosa` cuando hay un solo candidato claro.
5. **Mapeo histórico Prospectia:** `venta_exitosa_arte` / `venta_exitosa_ep` conservan la etiqueta original y se mapean a **Pago reportado** (ciclo abierto `en_conversacion` + `paymentReviewPending`). **Venta exitosa** solo con evidencia de confirmación (`alumno_matriculado` u operación confirmada por Caja).
6. **Campos facturación:** NO implementados (fase boleta/factura).

## Correcciones de revisión

1. **Reasignación manual:** se retiró `force_coordinator` del body HTTP. La autorización se basa en el acceso persistido «Coordinación de Educación» o en los privilegios de administración.
2. **Confirmación Caja:** valida operación Treasury (existencia + estado confirmable), remanente del depósito (total − ya aplicado a otras matrículas), locking/`Serializable` contra carrera, y **no** marca `won` con abono parcial en pago único (sí al completar total; en cuotas al cubrir 1.ª cuota). Además exige permiso de Caja (`AppModule.treasury` o rol `educacion_caja` / «caja»); asesor común → 403.
3. **Chat WA → ONE:** mali-whatsapp encola `wa.template.followup` (intento) y `wa.message.inbound` (reset) **solo con evidencia** (reply a seguimiento / opportunityId / waCycleId). Un solo ciclo abierto sin reply → `wa.message.ambiguous` (Por responder). ONE no aplica reset si `clearCycleLink` es falso.
4. **Cuotas posteriores:** si el ciclo ya cerró como `venta_exitosa` / venta `won`, una cuota adicional actualiza saldo sin degradar a `open`.
5. **Alcance cola/detalle:** filtro en servidor. Asesor = titular o tareas que cubre (`nextActionOwnerEmail` / `cover_task`). Coordinador = cola del equipo.

## Supuestos residuales

1. **Etapas:** catálogo acuerdos (`por_contactar`, `esperando_respuesta`, `en_conversacion`, `promesa_de_pago` + cierres). «Pago reportado» es estado de pago (`paymentReviewPending`), no slug de etapa.
2. **Idempotencia de formularios:** `EducacionCapture(sourceChannel, externalId)`.
3. **Contacto vs beneficiario:** `personId` = contacto; `beneficiaryPersonId` opcional. Teléfono compartido no fusiona fichas.
4. **Comparar opciones:** `interestOptions` JSON; segundo ciclo con `forceNewCycle` / endpoint adicional.
5. **Autoasignación WA:** mensaje/plantilla directa en Educación no asigna titular del ciclo; sí puede cubrir el chat y deja auditoría del autor.
6. **Cierre por pago:** Caja confirma (`confirm-caja`). Autorización Treasury sola no cierra (`settlementClosesCycleOne` = false). Path legado WA `associateCode` conserva `settlementClosesCycle` hasta cutover.
7. **Turnos:** `EducacionAdvisorShift` + presencia. Reparto al abrir turno con reserva 15 min; cron cada 10 min.
8. **Prospectia en mali-whatsapp:** sin dependencias activas; el puente activo es outbox WA→ONE + poller Prospectia→ONE.
9. **Cutover de autoridad y deploy prod:** fuera de esta entrega.
10. **Ambiguo inbound WA:** sin evidencia de vínculo (reply a seguimiento / ids explícitos) se encola `wa.message.ambiguous` aunque haya un solo ciclo abierto; el asesor vincula en ONE.

## Cómo probar en local

### API / tests

```bash
cd apps/api
npm run test:crm-educacion
```

### Postgres de ensayo (opcional, puerto 5433)

```bash
docker run -d --name mali-one-crm-test \
  -e POSTGRES_USER=mali -e POSTGRES_PASSWORD=mali -e POSTGRES_DB=mali_one_crm_test \
  -p 5433:5432 postgres:16-alpine

cd apps/api
set DATABASE_URL=postgresql://mali:mali@localhost:5433/mali_one_crm_test
npx prisma migrate deploy
```

### UI cola / ficha

1. Abrir CRM Educación → pestaña **Cola / ficha**.
2. Vista «Sin titular»: aparece captura ingestada (`POST /api/crm-educacion/captures` o widget).
3. Coordinador asigna con email de asesor (`POST .../assign` — sin `force_coordinator`).
4. Registrar primer contacto / reportar pago desde la ficha.
5. Confirmación Caja: `POST /api/crm-educacion/payments/confirm-caja` con `provider` + `provider_payment_id` reales de Treasury.

### mali-whatsapp

```bash
cd api
npx jest src/leads/mali-one-chat-events.spec.ts src/leads/mali-one-channel-event.service.spec.ts src/leads/education-inbound-attribution.util.spec.ts --runInBand
```

### Autenticación y permisos

El acceso por Google usa los permisos persistidos de App Users. CRM Educación habilita las vistas Mi trabajo y Equipo. La asignación manual sigue restringida a la autorización existente. Caja necesita CRM Educación y Treasury. La publicación local de ONE usa `127.0.0.1`.

### Verificación manual (asesor / coordinador / Caja)

1. **Caja:** usuario solo con `crm_educacion` → `POST .../payments/confirm-caja` = 403. Usuario con CRM Educación y Treasury → confirma.
2. **WA ambiguo:** mensaje libre con un ciclo abierto y sin reply a plantilla → outbox `wa.message.ambiguous`; contador ONE intacto. Reply a `wa.template.followup` → `wa.message.inbound` + reset del ciclo citado.
3. **2.ª cuota:** ciclo ya `venta_exitosa` / sale `won` → confirmar otro abono parcial; sale sigue `won`, etapa no baja a abierta.
4. **Cola:** `my_pending` filtra por titular o responsable de la tarea. `all_open` muestra el equipo para ambos roles. La ficha ajena conserva su comprobación de acceso.

## Divergencia / rollback (fase 5)

- Detectar: comparar conteos `EducacionOpportunity` vs ciclos WA; revisar `EducacionChannelEvent.error` y outbox WA `delivered_at IS NULL`.
- Antes de escrituras ONE nuevas: abortar cutover y mantener `COMMERCIAL_AUTHORITY=wa`.
- Después: reconciliar IDs (`channel+externalId`, `waCycleId`) antes de reactivar escritor WA; no borrar historia.

## Piloto local por ciclo

El piloto usa un ciclo de WhatsApp vinculado a exactamente una oportunidad abierta y revisada en ONE. Para esa ficha, cambiar etapa o reasignar desde la bandeja guarda en ONE. WhatsApp conserva el chat y su vínculo histórico con el ciclo. El comprobante y la fecha de próxima acción se registran en ONE. Caja confirma la venta exitosa.

- El cambio de estado de la bandeja entra por `PATCH /api/leads/contacts/:contactId/status`. Con un ciclo habilitado en el piloto, WhatsApp convierte el estado local a la etapa de ONE y llama a `PATCH /api/crm-educacion/internal/wa-pilot/:cycleId`.
- La misma integración lee etapa y titular de ONE para la ficha de WhatsApp. Si la API de ONE falla, la bandeja devuelve un error y la fila comercial histórica permanece protegida. El ajuste de las etiquetas visibles en WhatsApp queda para la lista oficial.
- Prospectia recibe una copia de la etapa mediante el campo **Etapa en MALI ONE** y conserva sus etiquetas de conversación y **Estados ATC**. El [contrato de la API](../prospectia-contract.md#escritura-de-la-etapa-desde-mali-one) describe el vínculo, la escritura y los reintentos.

El script de ensayo establece `CRM_EDUCACION_ONE_PILOT_CYCLE_IDS` dentro de su propio proceso para probar un ciclo específico. Los archivos de entorno normales prescinden de esa variable. La prueba usa el token interno de CRM Educación y verifica los reintentos y la protección de la fila histórica de WhatsApp mediante la migración `20261204143000_education_one_pilot`.

Para repetir la prueba, compila las dos API y prepara las copias locales. La base `mali_one_crm_test` en el puerto 5433 necesita los ciclos importados. La copia de WhatsApp en el puerto 5435 necesita la migración del piloto. Configura `CRM_IMPORT_ONE_URL` y `CRM_IMPORT_WA_URL` para esas copias y `CRM_PILOT_WA_CHECKOUT` con la ruta del checkout de WhatsApp. El comando se ejecuta desde `apps/api` de ONE.

```bash
node prisma/scripts/crm-educacion-wa-pilot-test.cjs
```

La prueba usa temporalmente un vínculo de un ciclo con conversación, restaura la oportunidad original al terminar y elimina sus registros de prueba. Usa la bandeja para las dos operaciones principales y compara las filas antes y después en ambas bases. El ensayo deja pendiente la activación general y el recorrido visual de la demo con el piloto habilitado.
