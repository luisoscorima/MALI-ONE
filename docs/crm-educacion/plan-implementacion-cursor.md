# Implementación del CRM Educación en MALI ONE

## Encargo para Cursor

Abre los repositorios MALI-ONE y mali-whatsapp. Lee primero los [acuerdos de trabajo](acuerdos-de-trabajo.md). Usa este archivo como plan de ejecución y toma los acuerdos como referencia para el comportamiento objetivo. El [plan de transición anterior](../crm-educacion-cutover.md) sirve para localizar mecanismos existentes. Contrasta sus detalles con el código antes de reutilizarlos.

Empieza por la fase 1. Entrega cada fase con los recorridos comprobados, las migraciones propuestas y las decisiones pendientes. Conserva los cambios locales ajenos. Trabaja en local y prepara los cambios de producción para una ejecución autorizada por separado. Facturación y la ampliación a PAM o Patronato quedan fuera del alcance de implementación.

## Modelo que guía el trabajo

- ONE gobierna la ficha de Educación, el ciclo, los roles de contacto y beneficiario, las opciones de curso y sede, el titular, la próxima acción y el cierre. Una persona puede participar en varios ciclos. Cada ciclo representa una decisión de matrícula. Comparar opciones mantiene un solo ciclo.
- mali-whatsapp opera la mensajería. Las acciones comerciales iniciadas desde su bandeja se guardan en ONE. Prospectia se integra directamente con ONE. Anura conserva el resultado técnico original y ONE registra el resultado comercial. Treasury conserva la operación financiera y Educación registra su aplicación y la confirmación de Caja.
- Etapas iniciales: **Por contactar**, **Esperando respuesta**, **En conversación** y **Promesa de pago**. «Evaluando» se incluye en «En conversación». La tarea, el pago reportado y el resultado de cierre se registran en campos propios. Conserva la etiqueta de origen al importar. Un comprobante reportado por un sistema anterior requiere evidencia de Caja para clasificarse como venta exitosa.

## Fase 1 · Del formulario a la primera atención

1. Revisa los modelos Prisma de Educación, la bandeja y las entradas de formularios de Meta, TikTok y web en ambos repositorios. Identifica para cada fuente dónde llega el formulario, qué ID permite reconocer reintentos y desde dónde se escribe hoy el ciclo. Empieza el recorrido con el formulario web que ya entra en ONE y usa el mismo contrato para los otros orígenes en la fase 2.
2. Extiende los modelos existentes de persona y oportunidad. Guarda las referencias de canal, los roles de contacto y beneficiario y las opciones de curso y sede. Permite datos por definir. Una referencia externa inequívoca permite reutilizar una ficha. Un teléfono compartido o una coincidencia dudosa se presenta para revisión. Abrir otro ciclo requiere otra decisión de matrícula.
3. Al recibir un formulario de interés, registra el origen y crea o vincula persona, ciclo en «Por contactar» y pendiente de primer contacto. Usa un ID estable de origen y una escritura atómica para que los reintentos produzcan un solo pendiente. Expón el pendiente en la bandeja existente del asesor y en la cola del coordinador. Para probar la primera entrega, permite que el coordinador asigne un ciclo de la cola. La rotación se activa en la fase 3.
4. Permite registrar la primera gestión desde la ficha. Un intento sin intercambio lleva a «Esperando respuesta». Una conversación efectiva lleva a «En conversación». El actor de la gestión queda en el historial.

**Aceptación.** Un formulario sin chat aparece en la cola. Tras asignarlo, aparece en los pendientes del asesor. Repetir el mismo formulario por reintento conserva un solo pendiente. Ana puede tener dos seguimientos con la misma ficha y con beneficiarios distintos. Comparar dos cursos o sedes para la misma matrícula conserva un ciclo.

## Fase 2 · Canales y continuidad del ciclo

1. Revisa el puente de eventos de mali-whatsapp, el receptor de ONE y el enlace de oportunidades. Aprovecha sus puntos de entrada para incorporar formularios de Meta y TikTok y las interacciones de WhatsApp. Procesa de forma repetible usando el ID del evento y guarda su resultado. Conserva el intento fallido para recuperación. La recepción del evento y su aplicación comercial deben poder comprobarse por separado.
2. Llama a ONE desde las acciones comerciales de la bandeja de WhatsApp. Quita la autoasignación de asesor al escribir y al enviar una plantilla directa. Comprueba ambos caminos con ciclo asignado y sin titular. Conserva el autor del envío.
3. Completa el enlace directo Prospectia → ONE. Inventaría y retira referencias y dependencias activas de Prospectia de mali-whatsapp cuando ONE cubra el flujo. Conserva las referencias históricas necesarias en ONE antes de retirar consumidores del otro lado. Revisa API, interfaz, configuración y trabajos en segundo plano.
4. Enlaza el mensaje al ciclo cuando haya evidencia clara. Un saludo queda por responder. Para respuestas ambiguas, el asesor selecciona el ciclo o marca consulta general. Permite confirmar en ONE si una llamada de Anura produjo conversación sobre ese ciclo y conserva el resultado técnico recibido.

**Aceptación.** Un formulario y un mensaje posterior sobre la misma matrícula aparecen en el mismo ciclo. Un saludo y una pregunta sobre una matrícula existente se atienden sin abrir otro ciclo. Un mensaje ambiguo deja la decisión al asesor. Prospectia sigue alimentando ONE al retirar su integración de mali-whatsapp.

## Fase 3 · Turnos, tareas y cierres

- Usa el calendario y la disponibilidad para repartir. Al abrir turno, el primer asesor conectado recibe su parte de la cola, desde los leads más antiguos. Reserva la parte de los demás hasta 15 minutos desde la apertura y luego repártela entre disponibles. Los nuevos ingresos durante el turno se reparten en rotación. Aplica continuidad con el titular de un ciclo abierto y con el titular del último cierre exitoso según los acuerdos.
- Permite cubrir una tarea puntual conservando al titular del ciclo. Restringe en el servidor la reasignación manual al coordinador y deja registro de actor, origen y motivo. A los tres días de atención con una tarea vencida, aplica la regla de reasignación. Para un formulario fuera de horario, el plazo empieza al abrir el siguiente turno. Para una acción pactada, empieza al vencer la tarea.
- Cuenta por ciclo y fecha de Lima hasta un intento de llamada y uno de mensajería entre plataformas. Una plantilla de seguimiento cuenta en mensajería. Una campaña general suma cero. Una respuesta atribuida reinicia solo el contador del ciclo correspondiente.
- Automatiza los cierres según los acuerdos. Tras el octavo intento, da 24 horas completas. La inactividad aplica al superar 30 días en Cursos de Arte o 60 en Extensión Profesional mientras la acción esté del lado del lead. Respeta la prioridad del octavo intento y protege los acuerdos a futuro, los pagos en revisión y las respuestas ambiguas recibidas a tiempo.

**Aceptación.** Prueba un domingo con turnos rotativos, un asesor ausente después de los 15 minutos, dos asesores conectándose a la vez y una llamada cubierta por otro asesor. Prueba el octavo intento cerca del vencimiento de inactividad, una respuesta ambigua antes del cierre y varios envíos por dos plataformas el mismo día.

## Fase 4 · Del pago reportado a la venta exitosa

- Guarda el código al recibir el comprobante y señala qué datos faltan del contacto o beneficiario. Si Treasury todavía no muestra la operación, vuelve a buscarla al actualizarse. Vincula automáticamente solo una coincidencia inequívoca de código, importe y moneda. Caja confirma la aplicación del dinero.
- Permite distribuir una operación entre varias matrículas sin superar el importe recibido, también con confirmaciones concurrentes. Si falta una instrucción de reparto, conserva el depósito pendiente de distribución hasta que el asesor la confirme con el contacto.
- Cierra como venta exitosa al confirmar Caja el total en pago único o la primera cuota completa en un plan autorizado. Conserva los saldos y vencimientos. La autorización de una operación por el proveedor deja la validación pendiente. Si quedan datos de la ficha, conserva la tarea de completarlos para la fase posterior.

**Aceptación.** Prueba código reportado antes de sincronizar, autorización pendiente, un depósito repartido, un depósito sin reparto y la diferencia entre un abono de pago único y una primera cuota completa.

## Fase 5 · Migración y cambio de autoridad

- Prepara un ensayo repetible de importación y reconciliación con conteos de personas, ciclos, titulares, actividades y pagos. Conserva los IDs de origen y distingue los vínculos ambiguos para revisión. Verifica que se pueda reejecutar y que mantiene el historial.
- Prueba los recorridos en ambos repositorios antes de cambiar la autoridad por canal. Cada ciclo tiene un único sistema que acepta cambios comerciales. Asegura que la bandeja y la mensajería de WhatsApp funcionen durante el cambio. Comprueba los consumidores de contactos compartidos, incluido PAM.
- Documenta cómo detectar una divergencia y volver atrás. Si ONE ya recibió escrituras nuevas, el regreso requiere reconciliarlas antes de reactivar el escritor previo.

## Decisiones pendientes para las fases que las necesitan

- Elegir el siguiente titular en una reasignación automática y fijar el inicio del plazo para tareas sin fecha acordada que aún no tienen regla.
- Definir el tratamiento de ciclos cuya categoría aún no permite aplicar el plazo de 30 o 60 días, y la prioridad de titular cuando haya varios ciclos abiertos con asesores distintos.
- Validar con el equipo el mapeo histórico de etiquetas de Prospectia y mali-whatsapp. Para la continuidad al volver, usar venta exitosa como cierre positivo inicial.
- Acordar campos obligatorios y formatos en la fase de facturación.

## Puntos de partida en el código

- **ONE.** `apps/api/prisma/schema.prisma`, `apps/api/src/modules/crm-educacion/`, `apps/api/src/modules/widgets/educacion/` y `apps/api/src/modules/treasury/`.
- **mali-whatsapp.** `api/src/leads/` para flujo y puente hacia ONE. Localiza en el código los puntos de envío de mensajes y plantillas y comprueba dónde se cambia el titular.
