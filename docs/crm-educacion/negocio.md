# CRM Educación: reglas de negocio

Reglas vigentes al 15 de diciembre de 2026. Une la propuesta de origen de leads (aprobada el 12/12), el modelo operativo
(10 y 11/12), los acuerdos de trabajo (4/12) y la matriz de permisos. Cuando dos documentos antiguos se contradecían, quedó la
decisión más reciente. Estado y pendientes: [../crm-educacion.md](../crm-educacion.md). Código: [tecnico.md](tecnico.md).

Si cambia el rumbo del producto, se edita **este** archivo y después el código.

## 1. Vocabulario

| Término | Qué es |
| --- | --- |
| **Persona** | Quién es. Una sola ficha en ONE, con sus teléfonos, correos, documento y referencias a WhatsApp, Prospectia y Anura. |
| **Lead** | La persona que nos consulta, con todo lo suyo. Tiene un asesor por programa para sus ciclos abiertos. |
| **Ciclo** | Un interés: un curso (o «por definir») para un participante. Tiene su propia etapa, captación y cierre. En el código es `EducacionOpportunity`. |
| **Contacto y participante** | El contacto pregunta y paga; el participante usa el servicio. Pueden ser la misma persona. |
| **Familia** | Agrupa personas. Otro hijo, otro curso u otra persona = otro ciclo del mismo lead. |
| **Línea / categoría** | Cursos de Arte (`ca`), Extensión Profesional (`ep`) o general. No es un área aparte. |
| **Cliente** | Quien tiene al menos un pago validado por Caja. Cuenta aunque haya pagado solo una parte. |

Captación y negociación usan palabras distintas. Cada una responde una sola pregunta:

| Término | Pregunta | Ejemplos | Parte |
| --- | --- | --- | --- |
| **Fuente** | ¿Quién o qué nos lo mandó? | Meta, TikTok, Web MALI, Redes sociales, Impresos, Correo, Directo, Sin dato | Captación |
| **Medio** | ¿Por qué camino entró? | Formulario, Botón o anuncio a WhatsApp, Enlace MALI ONE, Mensaje directo, Llamada, Registro del asesor, Importación | Captación |
| **Campaña o Detalle** | ¿Qué pieza exacta? | Nombre del formulario, titular del anuncio, etiqueta del enlace, página web | Captación |
| **Sistema** | ¿Dónde quedó registrado? | mali-whatsapp, Prospectia, Anura, ONE | Rastreo |
| **Canal** | ¿Por dónde conversamos? | WhatsApp, llamada, correo | Negociación |

## 2. Quién hace qué

ONE es el único CRM. Los demás sistemas reciben leads y alojan conversaciones; avisan a ONE y no deciden.

| Sistema | Qué hace |
| --- | --- |
| **MALI ONE** | Ficha de todos: personas, familias, ciclos, captación, asesor, etapa, venta y Caja. Registra cada llegada, reconoce los enlaces y es el único que asigna asesor. |
| **mali-whatsapp** | Recibe formularios de Meta y TikTok, anuncios, botón web y enlaces; es el canal de WhatsApp. Avisa a ONE cada llegada. Junto al chat muestra el bloque «En MALI ONE» (solo lectura) con «Abrir ficha en ONE». |
| **Prospectia** (Chatwoot) | Conversaciones. ONE importa sus contactos y le devuelve la etapa en el atributo «Estados CRM». |
| **Anura** | Llamadas. ONE las asocia a la persona y al ciclo como actividad. |
| **Treasury** (módulo de ONE) | Operaciones financieras (Niubiz, transferencias). Caja aplica su importe a la venta. |

## 3. Reglas que no se rompen

1. Una ficha por persona y un ciclo por interés, siempre en ONE.
2. **Solo ONE decide** la etapa, el asesor, la venta y el pago. Los demás sistemas avisan.
3. Toda llegada se registra en ONE con el mismo formato, venga de un formulario, un mensaje, una llamada o el asesor.
4. **La captación no se edita.** Se toma de la primera llegada del ciclo. Si la persona vuelve por otro anuncio, es una llegada
   nueva del mismo ciclo.
5. Las conversaciones son enlaces: ONE guarda dónde está cada chat o llamada, no copia los mensajes.
6. Un lead sin conversación es válido («solo ficha»).
7. **Nada se borra al migrar.** Lo viejo se cierra con un motivo.
8. Un reintento (webhook repetido, evento reenviado) no crea otra persona, otro ciclo ni otra venta.
9. Cubrir un chat no transfiere el lead, la propiedad ni la comisión.
10. Una falla entre sistemas deja el trabajo pendiente y visible; no se muestra como hecha una acción que ONE no aceptó.

## 4. Captación

### Jerarquía

Fuente → Medio → Detalle. Cada llegada lleva además el sello **Recibido por** (sistema + id original), que sirve para abrir y
auditar el registro, no para agrupar.

```
Meta ........................ Formulario (nombre del formulario) · Botón o anuncio a WhatsApp (titular del anuncio)
TikTok ...................... Formulario (campaña) · Botón o anuncio a WhatsApp (campaña, con enlace creado en ONE)
Web MALI .................... Formulario: ficha web (página) · Botón o anuncio a WhatsApp (página)
Redes sociales / Impresos / Correo .. Enlace MALI ONE (etiqueta: ca-rrss, v27-volantes…)
Directo ..................... Mensaje directo · Llamada (número marcado)
```

En «Registro del asesor» la Fuente la elige el asesor; en «Importación» sale de una columna del archivo. La lista de Fuentes es
editable en ONE. La Campaña y el Detalle se guardan tal como llegan, sin agrupar.

### Cómo se clasifica cada llegada

| Sistema | Llega como | Fuente | Medio | Detalle |
| --- | --- | --- | --- | --- |
| Prospectia | Atributos de anuncio a WhatsApp (`ctwa_*`) | Meta | Botón o anuncio a WhatsApp | Titular e id del anuncio |
| Prospectia | Atributo de formulario Meta (`meta_form_id`) | Meta | Formulario | Id del formulario |
| Prospectia | Sin atributos, creado del 4/6 a noviembre de 2026 | Directo | Mensaje directo | — |
| Prospectia | Sin atributos, antes del 4/6 o en diciembre | Sin dato | Mensaje directo | — |
| mali-whatsapp | Formulario de Meta | Meta | Formulario | Nombre del formulario |
| mali-whatsapp | Anuncio de Meta a WhatsApp | Meta | Botón o anuncio a WhatsApp | Titular e id |
| mali-whatsapp | Formulario de TikTok | TikTok | Formulario | Campaña |
| mali-whatsapp | Anuncio de TikTok a WhatsApp (con enlace de ONE) | TikTok | Botón o anuncio a WhatsApp | Campaña y etiqueta |
| mali-whatsapp | Botón de la web | Web MALI | Botón o anuncio a WhatsApp | Página |
| mali-whatsapp | Mensaje que viene de un enlace de ONE | La del enlace (o Sin dato) | Enlace MALI ONE | Etiqueta |
| mali-whatsapp | Mensaje sin pista | Directo | Mensaje directo | — |
| mali-whatsapp | Botón «Iniciar ciclo» del chat, sin llegada previa | Sin dato | Registro del asesor | Botón «Iniciar ciclo» en mali-whatsapp |
| ONE | Ficha web (widget) | Web MALI | Formulario | Página |
| ONE | Registro del asesor | La elige el asesor | Registro del asesor | — |
| ONE | Importación | Columna del archivo | Importación | Nombre del archivo |
| Anura | Llamada entrante de alguien sin ciclo abierto, atendida por un asesor de Educación (el ciclo queda con ese asesor) | Directo | Llamada | Número marcado |

En Prospectia la Fuente sale de los atributos personalizados, no de las etiquetas. WhatsApp no avisa cuándo un mensaje viene de
un anuncio de TikTok: por eso esos anuncios deben usar un enlace creado en ONE con Fuente TikTok.

### Enlaces creados en ONE

- Se crean en el módulo de enlaces. La persona escribe por WhatsApp; **ONE reconoce el enlace** en el texto del primer mensaje
  (mali-whatsapp ya no lo hace en Educación). El curso, el programa y la sede elegidos en el enlace pasan al ciclo; un curso que
  ya trae la llegada gana.
- «Enlace MALI ONE» es el Medio. La Fuente y la Campaña se eligen al crear el enlace; sin elegir quedan «Sin dato».
- **Un enlace por cada lugar donde se publica.** En un anuncio: Fuente Meta o TikTok y la campaña. En una publicación orgánica:
  Fuente Redes sociales, sin campaña. «Con pauta» = el lead tiene campaña.
- «redireccionamiento» no es captación: son enlaces que una asesora envía para pasar a la persona a otro número. La conversación
  se une al ciclo abierto que ya tiene en ese programa; solo si no tiene ninguno se crea uno con Fuente «Sin dato». Una
  redirección a Cursos de Arte no se une a un ciclo de Extensión Profesional, ni al revés (18/12/2026).
- Los enlaces que apuntan a números de Prospectia se reconocen en el primer mensaje de la conversación de Prospectia al crear el
  ciclo. El anuncio o formulario de Meta gana al enlace.

Fuente aprobada de las etiquetas existentes (12/12):

| Fuente | Etiquetas |
| --- | --- |
| Redes sociales | ca-rrss, ep-rrss, literatura-infantil (sin etiqueta), prospectia (según el enlace; si no hay pista, Sin dato) |
| Impresos (incluye banners, vitrinas, fichas, roll screens) | wa-brochures-ca, banners-ca, v27-volantes, v27-afiches, v27-roll-screen, v27-brochures, vitrina-ep, vitrina-ca, volantes, fichas-ca, fichas-ep, lima-v27 |
| Correo | mailing-ep, mailing-ca, boletin, boletin-julio |
| Web MALI | wsp-web |
| No es fuente | redireccionamiento |
| Fuera | pam (es de PAM), gran-muestra, test. Las viejas ws, wsp-improvisacio y wsp-improvistacion-teatral → Sin dato |

### Ficha web (widget)

Es de ONE. El widget recibe del documento padre la URL, el referrer, el origen (`wordpress_widget` o `landing`), las UTM y los
click ids (`gclid`, `fbclid`), y los conserva en la sesión hasta el envío. ONE ya no copia la ficha a mali-whatsapp: el contacto
aparece allí cuando la persona escribe.

### Línea de WhatsApp de una sede

En mali-whatsapp, Norte y Callao, Centro y Este, y Sur son programas de Cursos de Arte, y cada una de sus líneas es una sede.
Una llegada por esas líneas entra a ONE como Cursos de Arte (`ca`) y con esa sede de interés, salvo que el enlace ya traiga
otra sede. La sede guarda el id de Meta de su línea (`waPhoneNumberId`). Sin línea propia: Campoy y Sede Virtual.

Un ciclo de Norte y Callao, Centro y Este o Sur solo se asigna a un asesor que tenga esa sede en mali-whatsapp (hoy: Norte,
Asesor 1; Centro, Asesor 2 y Kiara; Sur, Asesor 3 y Dhayanis). mali-whatsapp rechaza a los demás. El reparto, la cola y la
cobertura aplican la regla; si la persona tiene otro ciclo abierto del mismo programa con un titular sin la sede, el grupo
queda para revisión (18/12/2026).

Un ciclo con conversación en Prospectia solo se asigna a un asesor con cuenta en Prospectia: sin ella no puede contestar.
Un ciclo nuevo desde Prospectia sin titular en ONE hereda a quien ya tiene la conversación allá, si está habilitado
(18/12/2026).

### Códigos de cursos

Vienen del «Generador de códigos de cursos» (Excel del 15/12/2026). Cada curso tiene 4 letras (`BALL`) y su línea:
CAC Cursos de Arte, DCC Diseño y Comunicaciones, ACL Cursos Libres (Arte y Cultura) y ACP para el programa de Gestión
Cultural (`PEGC`). El código de una oferta es `LÍNEA-CURSO-MODALIDAD-INICIO`: MMAA (mes y año) en CAC y ACL, versión de
4 dígitos en DCC y ACP. Los cursos que ONE no tenía entraron **inactivos**: no salen en la web ni en los enlaces hasta que
alguien los active. «Storytelling estratégico» quedó sin código porque el Generador lo separa en Básico y Completo.

### Qué se puede vender

- **Cursos de Arte:** las ofertas vigentes de SIGE (curso, sede, período, edad, horario y vacantes), copiadas cada 15 minutos
  y visibles en Catálogo → «Ofertas SIGE». Una oferta sin vacantes sale como «Llena». SIGE no se modifica desde ONE.
- **Extensión Profesional:** no está en SIGE. En Catálogo → Cursos y Programas, el interruptor «En CRM» dice si se ofrece.
  Arrancó encendido en lo que ya estaba activo; los cursos de Diseño y Comunicaciones nuevos arrancan apagados.

### Una sola ficha por persona

La ficha es una por persona, con sus ciclos de Cursos de Arte y Extensión Profesional, sus números, correos, chats, alumnos y
pagos. WhatsApp puede ocultar el número y da un identificador distinto en cada cuenta de WhatsApp Business, así que quien escribe por otra
línea puede llegar como alguien nuevo.

- **ONE reconoce solo** por contacto de WhatsApp, identificador de WhatsApp, contacto de Prospectia, documento, correo,
  teléfono y, si no hay nada más, @usuario. Prospectia no envía el @usuario.
- **Fichas repetidas (18/12/2026):** si dos fichas que escribieron por su cuenta comparten teléfono, correo o documento, salen
  en Coordinador → «Conflictos», como «Ficha repetida». Un alumno con los datos del papá no cuenta, ni dos fichas con documentos distintos.
- **Decide el coordinador**, nunca el asesor ni el sistema: «Unir en una ficha» o «Son personas distintas» (no vuelve a
  avisar). Cada ficha enlaza a sus chats de WhatsApp y Prospectia para leer la historia. Al unir elige qué ficha manda, qué ciclos abiertos son la misma compra (se cierran como duplicados; uno con pago no
  se puede cerrar) y qué asesor queda en cada programa si había dos.
- **Unir varias a la vez:** en cada par queda la ficha más antigua, sigue el asesor del ciclo más reciente y no se cierra ningún
  ciclo. Con pago, o si ese asesor no puede atender todos los ciclos, se decide uno por uno.
- **Confirmación:** antes de unir, una o varias, ONE resume lo que hará y avisa de que no se puede separar después.
- **Sin ningún dato en común**, el coordinador las une desde la ficha → Familia → buscar → «Es la misma persona».
- **Mientras no se decida**, no se reporta un pago si la otra ficha tiene un ciclo abierto del mismo programa. La asesora ve el
  aviso en ONE y en el chat. Corregir un pago observado por Caja sí se puede.
- Nada se borra: la ficha unida queda vacía y apunta a la otra; sus datos quedan en `EducacionPersonMatchReview`.

### Cuándo nace un ciclo nuevo

- Persona con un ciclo **abierto** de la misma línea (y el mismo curso, si viene): la llegada se une a ese ciclo.
- Cursos de Arte y Extensión Profesional son intereses distintos: la misma persona puede tener un ciclo abierto en cada uno y
  no es un posible duplicado. Otro chat de mali-whatsapp del mismo programa (por otra línea) se combina en el ciclo abierto,
  sin marca de revisión (18/12/2026). «Posible duplicado» queda para personas que comparten teléfono o correo con otra.
- Otro curso u otro participante a la vez: otro ciclo del mismo lead, con el mismo asesor.
- Ciclo **cerrado** y la persona vuelve: ciclo nuevo, con la llegada y la Fuente de ese momento. Vale también para Prospectia.
- Un contacto de Prospectia con un ciclo abierto del mismo programa por otro canal se une a ese ciclo.
- En Prospectia, si cambia el curso con el ciclo abierto, es el mismo ciclo: se actualiza el curso y queda registrado.
- Una consulta sobre una compra existente (voucher, comprobante, matrícula) es postventa: no abre ciclo.
- El tiempo solo no crea un ciclo vacío.

## 5. Etapas

| Etapa | Tipo | Quién la pone |
| --- | --- | --- |
| Por contactar | Abierta | Automática al nacer el ciclo. Todavía no hubo ningún intento nuestro. |
| Contactado | Abierta | Automática con el primer intento nuestro por cualquier canal (también una llamada no contestada). |
| Evaluando | Abierta | El asesor. Que el cliente responda no la pone sola. |
| Interesado | Abierta | El asesor. |
| Promesa de compra | Abierta | El asesor: hay acuerdo y fecha. |
| Pago reportado | Abierta | Solo al reportar el pago (ONE o mali-whatsapp). Nunca a mano. No se cierra por tiempo. |
| Venta exitosa | Cierre | Solo Caja, al confirmar el pago. Nunca a mano. |
| No interesado | Cierre | El asesor, ante un rechazo explícito. |
| Sin respuesta | Cierre | Automática: 24 h después del 8.º toque sin respuesta. |
| Inactividad | Cierre | Automática: 30 días en CA, 60 en EP y 30 en el resto, sin mensajes ni gestiones de ningún lado. |

Reglas automáticas:

- **Toque:** un día con al menos un intento nuestro en un canal; se cuenta uno por canal y por día (llamada, mali-whatsapp,
  Prospectia, masivo, manual). Cuando el cliente responde, los toques vuelven a cero y la etapa no cambia.
- **Para reasignar:** un ciclo con 3 días en «Por contactar» desde que se le asignó asesor aparece en la vista del coordinador.
  El sistema no reasigna solo. El plazo se reinicia con cada reasignación. También aparecen los casos de
  [cambio de equipo](#cambio-de-equipo-o-baja-del-asesor). El coordinador puede reasignarlos uno a uno o en grupo (marcados,
  página o todo el filtro), con un resumen antes de guardar; lo que el asesor elegido no puede atender queda en una lista de fallos.
- **Antes de cerrar por Inactividad** ONE mira la última actividad en mali-whatsapp y Prospectia. Si alguna no responde, no
  cierra.
- **A mano solo** Evaluando, Interesado, Promesa de compra y No interesado, en ONE, mali-whatsapp o Prospectia. Las demás
  las pone el sistema: ONE rechaza otra etapa y, si vino de Prospectia, le reenvía la suya.
- **Cambio deliberado** (asesor en ONE, mali-whatsapp o Prospectia): se aplica aunque baje la etapa. **Conciliaciones
  automáticas:** gana la etapa más avanzada. «Pago reportado» no se toma de mali-whatsapp y una venta confirmada por Caja
  siempre gana.
- Un ciclo cerrado no se reabre por sincronización; si la persona vuelve, nace otro (sección 4).
  Excepción: los que cerró la migración por Inactividad. Ese cierre quedó solo en ONE y el chat de mali-whatsapp sigue abierto.
  Se reabren si la persona vuelve a escribir, aunque su mensaje llegue junto con el aviso histórico, o si el coordinador lo
  asigna desde el chat (18/12/2026).

**Próxima acción y observación.** El asesor deja una observación visible por etapa; si lleva fecha, ese día el ciclo aparece en
«Pendientes». Tipos de tarea del sistema: Primer contacto, Reintento, Contacto acordado, Consultar por el pago prometido,
Completar ficha para facturación, Otro.

**Pendientes** = Observados de Caja (siempre arriba), no leídos, por contactar y observaciones para hoy de cualquier etapa.
Una observación vencida sigue en Pendientes hasta que se registra un toque; un recordatorio futuro se mantiene. En la ficha,
«Toques sin respuesta» vuelve a 0 cuando el cliente responde.

## 6. Asignación y permisos

- Solo ONE asigna asesor. El reparto por turnos weekday está apagado: los ciclos sin asesor esperan en «Para repartir» y el
  coordinador reparte ahí mismo con «Repartir por carga» o «Repartir equitativamente» (más antiguos primero), solo entre asesores
  **disponibles ese día** (calendario de Coordinador → Asesores disponibles).
- Los buscadores del CRM encuentran por nombre, DNI, teléfono, correo, alumno, curso, sede y operación, sin distinguir tildes ni
  mayúsculas. Deben coincidir todas las palabras escritas. En la cola salen todos los ciclos visibles del contacto.
- La asignación y la reasignación afectan solo a los ciclos abiertos de la persona en el programa elegido. CA y EP son independientes aunque un asesor atienda ambos. Los ciclos cerrados conservan su titular.
- El ciclo es por persona y programa, no por asesor. Si la persona escribe por dos líneas del mismo programa (por ejemplo, CA
  y Carabayllo), ONE une las llegadas en un ciclo, y asignar desde cualquiera de los dos chats asigna ese ciclo.
- Asignar desde el chat un ciclo cerrado por la migración lo reabre en la etapa que muestra el chat. Si la persona ya tiene
  otro ciclo abierto en el programa, se asigna ese. El asesor no puede tomarlo («Tomar lead»): lo asigna el coordinador.
  Otros cierres (venta, No interesado, Sin respuesta, Inactividad del cierre automático) no se reabren al asignar.
- Al crear un ciclo, ONE conserva al titular habilitado del programa. Si no hay titular abierto, recupera al último asesor habilitado del mismo programa entre los ciclos cerrados, sin límite de antigüedad. Después considera al asesor que registra o atiende una llamada. Si no hay candidato, espera el reparto.
- El reparto agrupa los pendientes por persona y programa y cuenta los ciclos efectivamente asignados. Si hay titulares abiertos distintos o un titular inhabilitado, el grupo queda para revisión.
- Leer o responder un chat, cubrir al titular y enviar plantillas no cambian la asignación. Si el lead está libre se puede responder y queda pendiente de reparto.
- WhatsApp y Prospectia no sustituyen al titular de ONE. Los casos con titular distinto entre ONE y WhatsApp van a la bandeja
  «Conflictos» (coordinación/admin), junto con las fichas repetidas. Se filtra por tipo y motivo, y se resuelve uno por uno, por
  marcados, por página o por todo el filtro: conservar el asesor de ONE, el último asignado, el de WhatsApp u otro, o cerrar
  por inactividad (solo coordinación). Con pago reportado se decide uno por uno. Un lote cerrado de 189 casos (15/12/2026) se puede sincronizar automáticamente tras
  revalidar: 146 con titular solo en ONE → WhatsApp; 43 con toma y atención en WhatsApp y sin titular en ONE → se reconoce
  ese asesor en ONE. El resto lo decide coordinación con la evidencia (dos asesores, toma, último mensaje, toques, pagos).

| Acción | Hoy | Regla final |
| --- | --- | --- |
| Asignar o reasignar (con motivo) | Quien ve las tres vistas | Igual |
| Cambiar etapa | El dueño del ciclo o el coordinador, solo a Evaluando, Interesado, Promesa de compra o No interesado | Igual |
| Importar plantilla | Quien ve las tres vistas | Igual |
| Reportar pago, registrar contacto | El dueño del ciclo o quien cubre la tarea, revisado en el servidor | Igual |
| Familia y participante | El dueño o quien ve las tres vistas, revisado en el servidor | Igual |
| «Ver como» y ver ciclos ajenos | Quien ve las tres vistas; cada asesor ve solo los suyos | Igual |
| Cambiar rol o equipo | Coordinador o Master, no los propios | Igual |
| Validar pagos (Caja) | Cajero y quien ve las tres vistas | Igual |
| Asignar chats de Educación | Reflejan la decisión de ONE por persona y programa | Igual |

**Regla final de asignación**, cuando el CRM esté cerrado: cada asesor ve solo los leads que el coordinador le asignó en ONE y no
puede cambiar el asesor. Vigente en local desde el 18/12/2026.

**Roles** (se guardan en mali-whatsapp): asesor → su bandeja; cajero → solo Caja y sin acceso a WhatsApp; coordinador, supervisor, gestor,
analista y master → las tres vistas; sin rol → no entra. Vale para usuarios de cualquier área. El administrador de ONE ve todo, salvo que
tenga un rol en mali-whatsapp: entonces manda ese rol.

**Equipo** = categoría Cursos de Arte o Extensión Profesional. Mover de equipo cambia qué leads recibe; general y zonas se conservan.

### Cambio de equipo o baja del asesor

El asesor que cambia de equipo termina lo que tiene en curso, no recibe nada nuevo del equipo que dejó y lo no trabajado pasa al
equipo actual. Antes de guardar, «Asesores disponibles» muestra cuántos leads abiertos, por contactar, promesas y pagos reportados
tiene en el equipo que deja.

| Lo que tenía en el equipo que dejó | Qué pasa |
|---|---|
| Por contactar | Pasa a «Para reasignar» de inmediato |
| En curso (contactado, evaluando, interesado, promesa) | Lo conserva y sigue abriendo el chat en mali-whatsapp. Si el cliente lleva 3 días sin responder, pasa a «Para reasignar» (solo para quien cambió de equipo) |
| Sin trabajar | Se cierra por inactividad con los plazos de siempre (30 días en CA, 60 en EP) y queda como su historial |
| Pago reportado | Lo conserva hasta que Caja lo revise |
| Cerrado | Es historial; no va a «Para reasignar». Si el cliente vuelve, es un ciclo nuevo para alguien actual de esa categoría |

Si la persona deja de trabajar (sin rol en mali-whatsapp), todos sus leads abiertos, salvo el pago reportado, van a «Para
reasignar». Si la copia de personas está vacía no se asume ninguna baja. Las líneas excluidas siguen bloqueadas siempre.

**Línea del lead:** solo recibe un lead quien puede abrir en mali-whatsapp la línea de su chat. Quien tiene una línea incluida a mano
la atiende aunque sea coordinador (La Molina, línea 52: solo ezurita). Los permisos de línea de mali-whatsapp son intencionales.

**Horario:** el día sin turno es descanso y no entra al reparto. Lo marcado en el calendario de disponibilidad manda sobre el horario. Las
horas, el almuerzo y el día remoto son solo informativos.

Ser administrador técnico no concede aprobación comercial ni financiera. Toda mutación guarda actor, fecha, estado anterior y
nuevo, origen y motivo.

## 7. De la promesa a la venta

1. **Promesa de compra.** El asesor registra el acuerdo, el curso y la fecha. El curso de interés y la sede se cambian en la
   ficha (Datos del ciclo) sin reportar un pago; no reservan vacante.
2. **Reportar pago.** Un modal en 4 pasos en la ficha: **Alumno** (quién estudia: el cliente u otra persona de su
   familia; Caja necesita tipo de documento, documento, nombres, apellidos, celular, correo y género), **Qué compra**
   (Cursos de Arte: sede, períodos, curso y horarios de SIGE, con vacantes; Extensión Profesional: programa, curso
   encendido «En CRM», versión —o mes y año de inicio en Cursos Libres— y modalidad; si el lead es general, el asesor elige la línea), **Pago** y **Resumen**.
   Cada pago lleva boleta o factura (con RUC de 11 dígitos y razón social) y anotaciones libres para Caja. Un pago puede
   cubrir varios cursos de una misma sede (carrito); Caja los confirma juntos con un solo comprobante. Un alumno es un
   ciclo: si un pago cubre a varios, en Qué compra se usa «+ Agregar otro alumno» (ver «Familia y depósitos compartidos»). El botón «Familia» de
   la ficha muestra el historial de pagos de cada alumno del cliente. La ficha muestra
   Comprobante, Validación de Caja y Venta como semáforo: gris sin empezar, ámbar en curso, rojo observado, verde listo.
   En el paso Pago el asesor busca la operación en Tesorería o marca
   «No encuentro…» con medio + N°. Indica el importe de este pago y, si paga en partes, el precio total. Si el pago no pasará por Tesorería (efectivo, crédito, otro),
   lo reporta «sin operación» con el medio; una transferencia siempre lleva su número. Exige los datos del participante:
   nombre, apellido, tipo de documento, documento, género, celular y correo (los dos últimos pueden ser del contacto), igual
   desde ONE que desde mali-whatsapp. Si el documento de un alumno nuevo ya tiene ficha, se pregunta antes de usarla y sus
   datos no se pisan. **Contacto y alumno no se mezclan:** si el cliente es el alumno, al reportar se actualizan nombre y
   apellido de su contacto en mali-whatsapp, y correo y documento solo si estaban vacíos; el celular y los permisos de envío
   no cambian. Si el alumno es otra persona, no se envía nada. El ciclo pasa a
   **Pago reportado** y entra en la lista de Caja. No cambia el precio, el dueño ni declara el saldo pagado.
3. **Caja valida** en un modal por pago. Elige la operación de Tesorería (o «sin operación» con fecha de pago, que parte de la del reporte), indica el importe aplicado, el
   N° de comprobante y lo vendido (curso, versión, modalidad, horario, sede). La fecha de boleteo es la de la validación. El sistema impide aplicar más que el saldo de la
   venta o que el remanente del depósito, también con confirmaciones simultáneas. Una operación rechazada o en estado
   desconocido no se acepta.
4. **Venta exitosa.** La confirmación de Caja cierra el ciclo como Venta exitosa, aunque el pago sea parcial. La venta queda
   «parcial» o «pagado» según el saldo. Los pagos siguientes (cuotas) se reportan sobre el mismo ciclo ganado y solo actualizan
   el saldo.
5. **Observación de Caja.** Si algo no cuadra, Caja observa el pago: vuelve al asesor en «Pago reportado» con la nota visible.
   Mientras esté observado, el ciclo no se cierra solo. Si el asesor lo cierra, el pago queda «Descartado».
   Caja también puede **anular una validación** con motivo: el pago vuelve a «Por boletear» y, si era el único, el ciclo se reabre.
6. **Depósito para varias matrículas.** El asesor registra una vez la operación y reparte el importe; la suma no puede superar lo
   recibido. Sin instrucción de reparto, el depósito queda «pendiente de distribución» y no asegura vacante ni cierra ciclos.

Una operación autorizada por el proveedor no cierra el ciclo sola: siempre hace falta Caja.

La etapa Pago reportado por sí sola no es un pago: sin importe ni operación, el ciclo no entra en Caja. Lo que no se puede
vincular con seguridad no llega a Caja para validar: lo tiene el asesor en Pendientes y dice si el cliente pagó. «Sí pagó» reabre el
ciclo si estaba cerrado, salvo que el cliente ya tenga otro abierto en el programa, y lo lleva a reportar; Caja valida
después. «No pagó» lo descarta con motivo. El coordinador no resuelve pagos.

## 8. Postventa

- El N° de comprobante que registra Caja al validar deja la venta como «boleteado».
- Matrícula y documento son trámites separados: boletear no matricula, y matricular no confirma el cobro. **La matrícula aún no
  se registra** (ver pendientes): falta decidir quién la registra y con qué requisitos.
- Facturación con campos obligatorios y comprobante conjunto para familias queda para una fase posterior.

## 9. Ejemplo completo

Ana consulta por fotografía desde un anuncio de Meta que entra a Prospectia: nace su ficha y un ciclo con captación Meta ·
Botón o anuncio a WhatsApp. El coordinador la reparte. La asesora la llama por Anura (Contactado) y sigue por mali-whatsapp:
todo cae en el mismo ciclo. Ana acepta pagar S/500 (Promesa de compra) y envía un comprobante de S/100; la asesora lo reporta
(Pago reportado). Caja encuentra la operación en Treasury y aplica S/100: el ciclo cierra como Venta exitosa, la venta queda
parcial con S/400 pendientes y Ana ya es cliente. Si después pregunta por su comprobante, es postventa. Si meses después quiere
otro curso, nace otro ciclo del mismo lead.

## 10. Decisiones pendientes

- Quién registra la matrícula y qué requisitos la habilitan (pago, datos, sin observaciones).
- Observación como lista cerrada por etapa: hay que definir las opciones.
- Con marketing: si la pauta de Meta y TikTok se detuvo a fin de noviembre (los contactos de diciembre sin atributos pasarían a
  «Directo»), si los formularios de Meta se dejaron de usar y si los anuncios de TikTok a WhatsApp ya usan enlaces de ONE.
- Ratificar estas reglas con asesor, coordinador y Caja con cinco casos: compra normal, captación repetida por otro medio,
  retorno tras inactividad, nuevo interés tras un cierre y pago parcial u observado.

### Producto 16/12 (decisiones 16/12)

- **Disponibilidad de asesores (hecho local 16/12):** el coordinador marca/desmarca disponibilidad por día Lima (14 días).
  Sin marca = disponible. Desmarcado = ausente: no entra al reparto carga/equitativo. Si llega un mensaje WA y el titular
  está ausente, otro disponible **cubre** (`nextActionOwnerEmail` + chat WA temporal); el titular (`advisorEmail`) y la
  comisión no cambian. El worker revisa cada diez minutos desde medianoche de Lima. Cuando el titular vuelve a estar
  disponible, ONE le devuelve la atención y encola la actualización de WhatsApp sin esperar un mensaje nuevo. Fuera de alcance: auto-cobertura de la cola de
  llamadas Anura (solo WA inbound + reparto). El turno weekday+hora no se usa para esto.
- **Medios sin Treasury:** Efectivo, Tarjeta, Enlace Niubiz, Transferencia IBK, Transferencia BCP AH, Transferencia BCP CTE,
  Dscto Planilla, Beca, Yape, Plin, Plataforma Pago Efectivo, Mercado Pago. **Todos exigen N° de operación.**
- **Varios pagos por ciclo:** cada reporte se acumula; uno no reemplaza al anterior (con o sin Treasury). Pueden existir
  **varios reportes pendientes a la vez** en Caja para el mismo ciclo; Caja valida cada uno.
- **Participante al asociar pago.** Tanto en ONE como en WhatsApp se puede elegir al contacto, seleccionar a otro miembro de la familia o crear al participante en el formulario de pago. ONE impide cambiarlo si hay pagos en revisión o validados.
- **Comprobante desde WA.** En Promesa de compra, Pago reportado o Venta exitosa cada imagen del chat (y su visor) ofrece «Reportar pago», con la imagen al lado del formulario. Desde el estado se puede subir una imagen opcional. ONE conserva la copia por reporte y Caja puede ampliarla y descargarla. Los comprobantes antiguos conservan su enlace.
- **Comprobante desde ONE.** «Reportar pago» en la ficha admite una imagen opcional (jpeg, png o webp, hasta 8 MB).
- **Ventas de Prospectia.** Un ciclo en Pago reportado sin venta en ONE (llegó así de Prospectia) se marca «Completar pago» y la ficha abre el formulario de pago.
- **Observaciones.** Cada reporte observado vuelve a Pendientes antes de los no leídos, incluso tras cerrar la venta. Reenviarlo conserva el original y su observación. Los demás pagos mantienen su estado.
- **Matrícula.** El asesor selecciona al participante y registra curso, horario y sede o programa, versión y modalidad. Caja revisa estos datos al validar.
- **Datos de la persona.** El distrito se elige de la lista cerrada de los 43 distritos de Lima Metropolitana (no son sedes). «Otro (fuera de Lima Metropolitana)» pide solo el departamento, de una lista cerrada de 25 (con Callao; Lima sirve para sus provincias). Se guardan en columnas propias: `district` (solo Lima Metropolitana) y `department` (un distrito de Lima implica Lima). Un distrito antiguo fuera de la lista se conserva hasta que lo cambien; la migración marcó como Lima los que coinciden sin importar tildes. La fecha de nacimiento exige al menos 3 años de edad.

### Toques y pago por participante (2026-12-15)

Al añadir un lead existente, solo el titular o quien lo cubre durante su ausencia puede registrar un toque en su ciclo. Otro curso abre un ciclo respetando la asignación por programa. Coordinación conserva la gestión desde la ficha.

En Resumen → Actividad reciente y en pestaña Actividad → Añadir toque. WhatsApp corporativo corresponde al teléfono del asesor. También se admite llamada, presencial, correo y otro. Se cuenta un toque por canal y día. En Familia se elige un participante por ciclo. Para el pago se requiere su identidad y se acepta el celular y correo del contacto o del participante.

### Familia y depósitos compartidos

En Familia, el parentesco describe a cada miembro dentro del grupo. Es opcional. Guardar participante cambia el alumno del ciclo actual. Añadir participante o curso en otro ciclo conserva el original y usa el mismo contacto y programa. El asesor se obtiene con la regla vigente del programa.

Un solo pago para varios alumnos se reporta desde «Reportar pago», con «+ Agregar otro alumno»: se elige otro ciclo abierto de la familia, un familiar sin ciclo abierto o un alumno nuevo (se crean su ficha y su ciclo en ese momento, aunque luego no se envíe el pago). Cada alumno lleva su curso, su importe y, si paga en partes, su precio total. La operación, la boleta o factura, la imagen y las anotaciones se llenan una vez.

Requiere ciclos abiertos, sin pagos en revisión ni observados. Si ya existe un precio acordado se cubre el saldo íntegro; las cuotas parciales y las de ciclos ganados se reportan en cada ciclo con la misma operación. La suma debe coincidir al céntimo con la operación de Tesorería. Si un alumno falla, no se reporta ninguno. Caja valida a cada alumno por separado, todos con la misma operación (o «sin operación»), y puede usar el mismo N° de comprobante.
