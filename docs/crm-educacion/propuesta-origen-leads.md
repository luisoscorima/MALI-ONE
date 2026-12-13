# Propuesta final: de dónde viene cada lead

2026-12-12 · Luis

## Resumen

Cada lead tendrá **una sola ficha, en MALI ONE**, con dos partes que no se mezclan:

- **Captación:** de dónde vino. Son tres datos: Fuente, Medio y Campaña o Detalle. Se fijan cuando nace el ciclo y no cambian.
- **Negociación:** qué pasó después. Incluye el Canal por donde conversamos, el asesor, la etapa, los pagos y la venta.

mali-whatsapp, Prospectia y Anura son **sistemas que reciben** leads y donde viven las conversaciones. Avisan a ONE de cada llegada; ninguno decide la etapa ni el asesor. Hoy unos 18.300 ciclos viven solo en mali-whatsapp; con esta propuesta pasan a ONE, y desde entonces ningún lead nuevo queda fuera.

## Cinco palabras, cinco preguntas

Hoy «canal» se usa para tres cosas distintas, y de ahí viene la confusión. Desde ahora cada palabra responde una sola pregunta:

| Término | Pregunta | Ejemplos | Parte |
| --- | --- | --- | --- |
| **Fuente** | ¿Quién o qué nos lo mandó? | Meta, TikTok, Web MALI, Redes sociales, Impresos, Correo, Directo | Captación |
| **Medio** | ¿Por qué camino entró? | Formulario, Botón o anuncio a WhatsApp, Enlace MALI ONE, Mensaje directo, Llamada, Registro del asesor, Importación | Captación |
| **Campaña o Detalle** | ¿Qué pieza exacta? | Nombre del formulario, titular del anuncio, etiqueta del enlace, página web | Captación |
| **Sistema** | ¿Dónde quedó registrado? | mali-whatsapp, Prospectia, Anura, ONE | Rastreo |
| **Canal** | ¿Por dónde conversamos? | WhatsApp, llamada, correo | Negociación |

Fuente, Medio y Campaña son los nombres estándar de marketing (utm_source, utm_medium y utm_campaign), los mismos que usan Meta, Google y los enlaces web. «Canal» queda solo para la negociación.

Aparte hay dos ejes que ya existen y no cambian: la **línea** (Cursos de Arte o Extensión Profesional) y las **personas**: el contacto, que pregunta y paga, y el participante, que usa el servicio. A veces son la misma persona.

## Cómo está hoy

Hoy el ciclo tiene dos dueños: tres de cada cuatro ciclos de mali-whatsapp no tienen ficha en ONE. Cifras de producción al 12 de diciembre de 2026:

|  | MALI ONE | mali-whatsapp |
| --- | --- | --- |
| Ciclos | 8.824 | 21.202 (desde el 23 de septiembre) |
| Están en los dos | 2.914 | 2.914 |
| Solo en este sistema | 5.910 (casi todos de Prospectia) | 18.290 |

Cuatro problemas causan la confusión:

1. **Dos dueños del ciclo.** mali-whatsapp crea y asigna sus propios ciclos. ONE solo tiene ficha de los que vienen de Prospectia, de la ficha web o de los que se unieron después. El resto aparece en ONE leído al vuelo; si mali-whatsapp no responde, esos leads desaparecen de la cola.
2. **La fuente se pierde al pasar a ONE.** ONE guarda «prospectia» en 8.593 ciclos; la fuente real está en los atributos de Prospectia, que ONE no lee. mali-whatsapp sí guarda el formulario, el anuncio y el enlace, pero no se lo pasa a ONE.
3. **«Canal» significa tres cosas.** En la ficha, «Sistema» y «Canal de ingreso» mezclan dónde se guarda el lead, por dónde llegó y por dónde se conversa.
4. **La vía de eventos existe, pero a medias.** mali-whatsapp ya envía a ONE 8.773 cambios de etapa y 339 mensajes. ONE ya sabe recibir formularios de Meta y TikTok, pero mali-whatsapp nunca los envía, y los cambios de etapa de los ciclos que solo están en mali-whatsapp se descartan.

## Reglas

1. **Una ficha por persona y un ciclo por participante, siempre en ONE.** Quien pregunta para sí mismo es una persona; una familia agrupa a varias.
2. **Solo ONE decide** la etapa, el asesor, la venta y el pago. Los demás sistemas avisan; no deciden.
3. **Toda llegada se registra en ONE** con el mismo formato, venga de un formulario, un mensaje, una llamada o el asesor.
4. **La captación no se edita.** Se toma de la primera llegada del ciclo. Si la persona vuelve por otro anuncio, es una llegada nueva del mismo ciclo, no un cambio de fuente.
5. **Las conversaciones son enlaces.** ONE no copia mensajes: guarda dónde está cada chat o llamada y lo abre.
6. **Un lead sin conversación es válido** («solo ficha»). Se contacta desde ONE, por llamada o plantilla.
7. **Nada se borra al migrar.** Lo viejo se cierra con un motivo; no se elimina.

## El modelo

_(Aquí el documento original muestra un diagrama del modelo: cada sistema avisa a ONE con una llegada y la ficha nace en ONE.)_

Es tu gráfico corregido. Cualquier fuente puede caer en cualquier sistema: Meta llega a Prospectia y a mali-whatsapp, según el número del anuncio. ONE también recibe directamente la ficha web, el registro del asesor y la importación. Cada sistema avisa a ONE con una llegada, y la ficha nace en ONE. La negociación vuelve al canal, donde vive la conversación.

### Jerarquía de trazabilidad

Tres niveles, de lo general a lo exacto: **Fuente → Medio → Detalle.**

```
Meta
 ├─ Formulario ................. nombre del formulario
 └─ Botón o anuncio a WhatsApp . titular del anuncio
TikTok
 ├─ Formulario ................. campaña
 └─ Botón o anuncio a WhatsApp . campaña (enlace creado en ONE)
Web MALI
 ├─ Formulario (ficha web) ..... página
 └─ Botón o anuncio a WhatsApp . página
Redes sociales / Impresos / Correo
 └─ Enlace MALI ONE ............ etiqueta (ca-rrss, v27-volantes…)
Directo
 ├─ Mensaje directo ............ —
 └─ Llamada .................... número marcado
```

Además, cada llegada lleva un sello fuera del árbol: **Recibido por** (sistema + id original). Sirve para abrir el registro original y comprobarlo, no para agrupar. En «Registro del asesor» la fuente la elige el asesor, y en «Importación» viene de una columna del archivo.

| Fuente | Medio | Detalle | Recibido por |
| --- | --- | --- | --- |
| Meta | Botón o anuncio a WhatsApp | «Inscríbete en Cerámica» | Prospectia #4521 |
| Redes sociales | Enlace MALI ONE | ca-rrss | mali-whatsapp #88213 |
| Directo | Llamada | 01-204-0000 | Anura #771 |

Cada nivel sirve para algo distinto: la **Fuente**, para reportes de marketing (pagado contra orgánico); el **Medio**, para saber cómo atender (a un formulario se le llama, a un mensaje se le responde); el **Detalle**, para saber qué pieza funcionó; y el sello, para auditar o abrir el chat.

### En la base de datos de ONE

- **Llegada** = la tabla de capturas que ya existe (EducacionCapture), ampliada. Cada fila guarda el sistema que la recibió, su id en ese sistema, Fuente, Medio, Campaña, el Detalle tal como llegó y la fecha. Ya evita duplicados: si el mismo formulario llega dos veces, entra una sola.
- **Captación del ciclo** = copia de los datos de su primera llegada, guardada en el ciclo para filtrar rápido.
- **Conversaciones** = una lista de enlaces por ciclo: canal, sistema, id de la conversación o llamada, y fecha. Reemplaza los campos sueltos de hoy (id de ciclo de WhatsApp, id de conversación de Prospectia).
- **Fuente** = una lista editable en ONE: agregar una fuente nueva, por ejemplo Google, no requiere cambiar código.
- El campo «canal» de hoy deja de mostrarse. Queda solo como dato técnico.

## Mapeo de lo que existe

**Regla de trazabilidad:** cada llegada guarda el sistema, la Fuente, el Medio, el Detalle tal como llegó (sin agrupar ni traducir) y el id original. Lo único que se agrupa es la Fuente.

| Sistema | Llega como | Fuente | Medio | Detalle guardado |
| --- | --- | --- | --- | --- |
| Prospectia | Contacto con atributos de anuncio a WhatsApp (ctwa_*) | Meta | Botón o anuncio a WhatsApp | Titular e id del anuncio |
| Prospectia | Contacto con atributos de formulario Meta (meta_form_id) | Meta | Formulario | Id del formulario |
| Prospectia | Sin esos atributos, creado del 4 de junio a noviembre de 2026 | Directo | Mensaje directo | — |
| Prospectia | Sin esos atributos, anterior al 4 de junio o de diciembre | Sin dato | Mensaje directo | — |
| mali-whatsapp | Formulario de Meta | Meta | Formulario | Nombre del formulario |
| mali-whatsapp | Anuncio de Meta a WhatsApp | Meta | Botón o anuncio a WhatsApp | Titular e id del anuncio |
| mali-whatsapp | Formulario de TikTok | TikTok | Formulario | Nombre de la campaña |
| mali-whatsapp | Anuncio de TikTok a WhatsApp, con enlace creado en ONE | TikTok | Botón o anuncio a WhatsApp | Campaña y etiqueta del enlace |
| mali-whatsapp | Botón de la web | Web MALI | Botón o anuncio a WhatsApp | Página de la web |
| mali-whatsapp | Mensaje que viene de un enlace creado en ONE | La elegida en el enlace (o Sin dato) | Enlace MALI ONE | Etiqueta del enlace |
| mali-whatsapp | Mensaje sin ninguna pista | Directo | Mensaje directo | — |
| ONE | Ficha web (widget) | Web MALI | Formulario | Página de la web |
| ONE | Registro del asesor | La elige el asesor | Registro del asesor | — |
| ONE | Importación | Columna del archivo | Importación | Nombre del archivo |
| Anura | Llamada de alguien nuevo | Directo | Llamada | Número marcado |

**TikTok también tiene anuncios a WhatsApp, no solo formularios.** La diferencia con Meta es que WhatsApp no avisa cuándo un mensaje viene de un anuncio de TikTok. Hoy mali-whatsapp solo reconoce los formularios de TikTok, así que los mensajes de sus anuncios a WhatsApp entran como «Mensaje directo» y su fuente se pierde. La solución es la regla de enlaces: el anuncio de TikTok usa un enlace creado en ONE, con Fuente TikTok y su campaña, y ONE lo reconoce por el texto del mensaje.

**Prospectia:** la fuente sale de los atributos personalizados, no de las etiquetas. La etiqueta «Meta» de hoy coincide casi siempre con un anuncio a WhatsApp: 3.727 de los 3.850 ciclos con esa etiqueta traen sus atributos. Los atributos existen desde el 4 de junio de 2026; un contacto sin atributos solo es «Directo» si es posterior.

**Lo de diciembre no es una falla de ONE.** ONE vuelve a leer cada contacto de Prospectia cada pocos minutos (la última lectura fue hoy), así que los atributos llegarían si existieran. Lo que cambió es el tráfico: los anuncios entran por la bandeja «WA EP» de Prospectia, que recibió 943 contactos nuevos en octubre, 427 en noviembre y solo 8 en diciembre. En mali-whatsapp pasa lo mismo: el último lead de anuncio de Meta y el último formulario de TikTok llegaron el 30 de noviembre. Todo indica que la pauta se detuvo a fin de noviembre. Si marketing lo confirma, los contactos de diciembre sin atributos pasan a «Directo»; mientras tanto quedan «Sin dato».

### Prospectia: cuándo se abre un ciclo nuevo

Hoy ONE crea **un solo ciclo por contacto de Prospectia, para siempre**: la base no permite un segundo. Eso tiene dos efectos:

- Si cambia el curso en Prospectia, ONE no se entera: el curso solo se copia al crear el ciclo. Hoy hay 30 ciclos abiertos con un curso distinto en Prospectia (por ejemplo, Ballet en ONE y Pequeños Artistas en Prospectia).
- Si el ciclo se cerró y la persona vuelve a escribir, ONE no abre uno nuevo. Hoy pasó una sola vez, pero con 5.575 ciclos cerrados va a crecer.

Propuesta:

- **Ciclo abierto y cambia el curso: mismo ciclo.** Se actualiza el curso y queda registrado el cambio; no es una llegada nueva. Si el curso nuevo es para otra persona (por ejemplo, otro hijo), el asesor la registra como otro participante desde la pestaña Familia, y eso sí abre otro ciclo.
- **Ciclo cerrado y la persona vuelve: ciclo nuevo**, con una llegada nueva y la fuente de ese momento. Es la misma regla que ya usa mali-whatsapp.
- Para eso, el id de Prospectia pasa a la tabla de llegadas y el ciclo deja de estar atado a un solo contacto de Prospectia.

### Enlaces creados en ONE

Se crean en el módulo de enlaces de ONE, pero la persona escribe por WhatsApp, así que **los recibe mali-whatsapp**. Hoy mali-whatsapp descarga el catálogo de ONE y compara el texto del mensaje. Con la propuesta, mali-whatsapp solo avisa a ONE el primer mensaje de cada conversación nueva (ese evento ya existe) y **ONE lo reconoce con su propio catálogo**. Así el código de enlaces vive en un solo lugar.

«Enlace MALI ONE» es el **Medio**, no la Fuente: nombra la herramienta, no lo que trajo a la persona. La **Fuente** y la **Campaña** son campos del enlace que se eligen al crearlo; si nadie los elige, quedan «Sin dato». El texto de cada enlace ya dice dónde se publicó («vi esta información en el volante de…»), así que elegirla es inmediato. Pero no dice si hubo pauta: un mismo enlace de redes puede ir en una publicación orgánica o en un anuncio de Meta o TikTok.

Por eso, **un enlace por cada lugar donde se publica.** Si va en un anuncio, el enlace lleva Fuente Meta o TikTok y el nombre de la campaña. Si va en una publicación orgánica, lleva Fuente Redes sociales y no tiene campaña. Así «con pauta o sin pauta» se lee directo: el lead tiene campaña o no la tiene. Los enlaces de redes actuales (ca-rrss y ep-rrss, el 72 % de los clics) quedan «Redes sociales» sin campaña, porque hoy no se puede saber en cuáles anuncios se usaron.

Revisé las 24 etiquetas: qué dice el texto de cada enlace y cuántos ciclos creó en mali-whatsapp. Fuente de cada una (aprobada el 12 de diciembre de 2026):

| Etiqueta | Enlaces | Clics | Ciclos en mali-whatsapp | Dónde se publicó (texto del enlace) | Fuente propuesta |
| --- | --- | --- | --- | --- | --- |
| ca-rrss | 36 | 8.132 | 398 | Redes sociales | Redes sociales |
| ep-rrss | 24 | 5.425 | 158 | Redes sociales | Redes sociales |
| redireccionamiento | 4 | 468 | 148 | Mensaje de una asesora («te saluda Karol…») | No es fuente (ver abajo) |
| wa-brochures-ca | 40 | 791 | 121 | Brochure de la sede | Impresos |
| banners-ca | 4 | 510 | 115 | Banner, vinil o prisma de la sede Lima | Impresos |
| v27-volantes | 24 | 270 | 78 | Volantes de VeraneArte 2027 | Impresos |
| v27-afiches | 23 | 65 | 40 | Afiches de VeraneArte 2027 | Impresos |
| mailing-ep | 27 | 1.329 | 34 | Mailing | Correo |
| v27-roll-screen | 28 | 107 | 31 | Roll screen de VeraneArte 2027 | Impresos |
| v27-brochures | 25 | 206 | 26 | Brochures de VeraneArte 2027 | Impresos |
| mailing-ca | 2 | 267 | 26 | Mailing | Correo |
| vitrina-ep | 25 | 118 | 24 | Vitrina | Impresos |
| wsp-web | 24 | 238 | 17 | La web | Web MALI |
| vitrina-ca | 4 | 53 | 13 | Flyer en Innova Schools | Impresos |
| volantes | 3 | 76 | 8 | Volante de la sede Lima | Impresos |
| fichas-ca | 34 | 58 | 5 | Ficha informativa | Impresos |
| fichas-ep | 24 | 59 | 4 | Ficha informativa | Impresos |
| prospectia | 4 | 437 | 3 | Redes sociales o sin pista; llegan a números de Prospectia | Redes sociales o Sin dato, según el enlace |
| boletin | 4 | 156 | 2 | Boletín del MALI | Correo |
| boletin-julio | 1 | 57 | 1 | Boletín del MALI | Correo |
| lima-v27 | 2 | 3 | 0 | Mochila y prisma de VeraneArte 2027 | Impresos |
| (sin etiqueta) literatura-infantil | 1 | 151 | 0 | «Vengo de redes sociales» | Redes sociales |

**Quedan fuera:** pam (es del área PAM: sus 8 contactos no crearon ningún ciclo de Educación), gran-muestra (1 clic, ningún lead) y test (una prueba, ningún lead). Hay además tres etiquetas viejas con un lead cada una (ws, wsp-improvisacio, wsp-improvistacion-teatral) que ya no existen en ONE: van como «Sin dato».

**Tres ajustes que salen de esta revisión:**

1. **Presencial se junta con Impresos.** Banners, vitrinas, fichas y roll screens son piezas impresas, igual que volantes y brochures; el Detalle dice cuál y dónde. Es una fuente menos.
2. **«redireccionamiento» no es captación.** Son enlaces que una asesora envía para pasar a la persona a otro número. No traen a nadie nuevo: la conversación se une al ciclo que la persona ya tiene, como un canal más. Solo si no tiene ningún ciclo se crea uno, con Fuente «Sin dato».
3. **ONE también reconoce los enlaces que llegan a Prospectia.** Los enlaces con etiqueta prospectia y literatura-infantil apuntan a números de Prospectia: de 588 clics, solo 3 llegaron a mali-whatsapp. ONE debe leer el primer mensaje de las conversaciones de Prospectia igual que el de mali-whatsapp.

### Ficha web

El widget es de ONE: ONE recibe el formulario y hoy, además, lo copia a mali-whatsapp, que crea su propio ciclo. Por eso parecía que entraba por mali-whatsapp. Con la propuesta, ONE deja de copiarlo como lead. Si hay que enviar el mensaje de bienvenida por WhatsApp, ONE se lo pide a mali-whatsapp y esa conversación queda enlazada al ciclo.

## Quién hace qué

ONE pasa a ser el único CRM. mali-whatsapp, Prospectia y Anura quedan como sistemas que reciben y canales donde se conversa.

| Sistema | Hoy | Con la propuesta |
| --- | --- | --- |
| MALI ONE | Ficha de una parte de los leads. Decide la etapa solo en esos. | Ficha de todos: personas, familias, ciclos, captación, asesor, etapa y Caja. Registra todas las llegadas, reconoce los enlaces y es el único que asigna asesor. |
| mali-whatsapp | Tiene su propio CRM de ciclos: los crea, asigna y mueve de etapa. ONE arbitra los cambios. | Recibe formularios de Meta y TikTok, anuncios, botón web y enlaces; es el canal de WhatsApp. Avisa a ONE cada llegada. Junto al chat muestra un panel corto de la ficha de ONE. No crea ciclos propios. |
| Prospectia | Conversaciones. ONE importa contactos y le devuelve la etapa. | Igual. Cada contacto entra como llegada, con su fuente tomada de los atributos. |
| Anura | Llamadas que ONE asocia a ciclos. | Igual. Una llamada de alguien nuevo crea una llegada «Llamada». |

**Cambios en mali-whatsapp:**

1. **Un evento único, «nueva llegada».** Cada vez que llega un lead (formulario, anuncio, botón, enlace o mensaje), mali-whatsapp lo envía a ONE por la vía de eventos que ya existe. Lleva los datos de contacto (teléfono, usuario de WhatsApp, correo, DNI), Fuente, Medio, Campaña, Detalle, el id de la conversación y el texto del primer mensaje.
2. **ONE contesta con el id del ciclo** y mali-whatsapp lo guarda. Así cada conversación sabe a qué ficha pertenece.
3. **Los asesores siguen conversando en mali-whatsapp, pero la ficha vive solo en ONE.** Junto al chat hay un panel corto: etapa, asesor (solo lectura) y siguiente acción, con un botón «Abrir ficha en ONE» para todo lo demás (familia, participantes, notas, Caja). Así cada campo nuevo se construye una sola vez.
4. **Se retira de mali-whatsapp:** la asignación automática, los vencimientos, la tabla de ciclos como fuente de verdad, el reconocimiento de enlaces y la recepción de la ficha web. La tabla de ciclos puede quedar como copia de lectura durante la transición.

**Se retira de ONE:** las filas leídas al vuelo desde mali-whatsapp, el arbitraje de etapas entre los dos sistemas, la marca de quién manda en cada ciclo y la copia de la ficha web a mali-whatsapp.

## Asignación

Solo ONE asigna el asesor. Mientras tanto se mantiene el modo permisivo de hoy: un asesor puede tomar un lead desde mali-whatsapp, pero mali-whatsapp se lo pide a ONE y muestra lo que ONE responde.

**Regla final**, para cuando el CRM Educación esté cerrado en ONE y en mali-whatsapp: cada asesor ve solo los leads que el coordinador le asignó explícitamente en ONE, y no puede cambiar el asesor.

### Qué puede hacer cada uno hoy

| Acción | Hoy | Dónde se controla | Con la regla final |
| --- | --- | --- | --- |
| Asignar un lead de la cola a un asesor | Solo coordinador | Servidor y pantalla | Igual |
| Reasignar a otro asesor, con motivo | Solo coordinador | Servidor y pantalla | Igual |
| Cambiar la etapa de un ciclo | El dueño del ciclo o el coordinador | Servidor y pantalla | Igual |
| Importar leads desde una plantilla | Solo coordinador | Servidor | Igual |
| Confirmar o descartar vínculos ONE ↔ mali-whatsapp | Solo coordinador | Servidor | Desaparece en la fase 5: ya no habrá dos ciclos que unir |
| Reportar pago y registrar primer contacto | El dueño del ciclo o quien cubre la tarea | Solo pantalla | Igual, y también en el servidor |
| Familia y participante | El dueño del ciclo | Solo pantalla: el servidor no lo revisa | El dueño o el coordinador, revisado en el servidor |
| Ver la cartera de cualquier asesor («Ver como») | Todos (atajo provisional en el código) | — | Solo coordinador |
| Ver ciclos de otros asesores | Todos | — | Cada asesor ve solo los suyos |
| Validar pagos (Caja) | Todos los usuarios del CRM | — | Un rol de Caja, cuando se defina |

**Actualización del 12 de diciembre de 2026:** mientras no existan roles, todo usuario de CRM Educación puede hacer lo que dice «Solo coordinador»: asignar, reasignar, mover etapas ajenas, importar y revisar vínculos. El control por rol ya está escrito y apagado. Para activarlo basta un cambio en el código: entonces solo podrán hacerlo quienes tengan el permiso «Coordinador de CRM Educación» o sean administradores. Lo que falta para la regla final es cerrar lo que hoy está abierto a todos: «Ver como», ver ciclos ajenos y la familia.

## Cómo se ve en pantalla

En la ficha del ciclo, las filas «Sistema» y «Canal de ingreso» se reemplazan por tres bloques:

- **Captación:** Meta · Formulario · [FORM EP] Cursos libres-JUNIO · 12 dic 2026 · recibido por mali-whatsapp.
- **Llegadas** (cuando hay más de una): 12 dic, Formulario de Meta · 14 dic, Mensaje directo · 15 dic, Llamada.
- **Conversaciones:** WhatsApp (abrir) · Prospectia (abrir) · Anura, 2 llamadas. Si no hay ninguna: «Sin conversación todavía».

En la cola, los filtros «Sistema» y «Canal de origen» se reemplazan por **Fuente**, **Medio**, **Campaña** y **Conversación** (con o sin). La pestaña Familia muestra la misma captación en cada ciclo. Con eso sale también un reporte simple: leads, ventas y monto por Fuente y por Campaña.

## Migración de los datos históricos

Se migran dos grupos: los 8.824 ciclos que ya están en ONE reciben su captación, y los 18.290 que viven solo en mali-whatsapp se crean en ONE.

**Ciclos que ya están en ONE (8.824).** La captación sale de tres fuentes:

- la primera llegada en mali-whatsapp, si el ciclo está enlazado (2.914);
- los atributos de Prospectia (3.803 de anuncio a WhatsApp, 177 de formulario Meta);
- la ficha web (231).

Los de Prospectia sin atributos quedan «Directo» si se crearon del 4 de junio a noviembre (4.335), y «Sin dato» si son anteriores (112) o de diciembre (173).

**Ciclos que solo están en mali-whatsapp (18.290).** Se reenvían a ONE con el mismo evento «nueva llegada» que usarán los leads nuevos, así que no hay un segundo camino de código. Por medio de su primera llegada:

| Primera llegada en mali-whatsapp | Ciclos | Sin chat unido al ciclo |
| --- | --- | --- |
| Mensaje directo | 7.212 | 5.775 |
| Formulario de TikTok | 3.772 | 3.522 |
| Botón web | 2.996 | 1.728 |
| Formulario de Meta | 1.818 | 1.802 |
| Enlace MALI ONE | 1.061 | 550 |
| Ficha web | 868 | 792 |
| Anuncio a WhatsApp | 554 | 378 |

«Sin chat unido al ciclo» no siempre significa que no escribió: muchos mensajes directos sí tienen conversación, pero no quedó unida al ciclo. La migración la une por persona.

**Abiertos viejos.** De esos 18.290, 16.854 siguen abiertos. Por tiempo sin actividad:

| Sin actividad | Abiertos | Con asesor en mali-whatsapp |
| --- | --- | --- |
| Menos de 30 días | 3.079 | 2.551 |
| 30 a 60 días | 4.412 | 2.391 |
| Más de 60 días | 9.363 | 5.768 |

Los de menos de 30 días entran abiertos, con el asesor que ya tienen. Los de 30 días o más entran cerrados como «Inactividad (migración)», con los días sin actividad contados desde la última interacción, por ejemplo «74 días sin actividad». Si no hay ninguna interacción registrada, dice «Sin actividad registrada». Quedan en el historial y se reabren solos si la persona vuelve a escribir. Así la cola recibe unos 3.100 leads y no 16.900.

**Control:** al terminar, cada ciclo de mali-whatsapp debe tener su ciclo en ONE (21.202 = 21.202), y se revisan a mano 20 fichas al azar, una por fuente.

## Fases

Son cinco fases en orden. Cada una se puede publicar sola y deja el sistema funcionando.

1. **Acordar el catálogo.** Esta propuesta y sus decisiones. No hay código. **Terminada el 12 de diciembre de 2026.**
2. **ONE ordena la captación.** Se amplía la tabla de llegadas, se agrega la captación al ciclo, la lista de conversaciones, la lista de fuentes y el campo Fuente en los enlaces. Se rellenan los 8.824 ciclos actuales y cambian la ficha y los filtros. No toca mali-whatsapp. **Hecha y probada en local el 12 de diciembre de 2026; falta publicarla.** Los 8.525 ciclos locales quedaron con captación: Meta 3.975, Directo 4.306, Sin dato 99 y Web MALI 145. Los ciclos que solo están en mali-whatsapp se clasifican al mostrarlos. Al publicar, el proceso de fondo rellena los 8.835 ciclos de producción en unos 18 minutos.

    - Listo cuando: cada ciclo de ONE muestra Fuente y Medio, y «Sin dato» queda solo en los casos de la regla.
3. **mali-whatsapp avisa cada llegada.** Envía el evento «nueva llegada» y ONE crea o une siempre el ciclo, y reconoce los enlaces. ONE deja de copiar la ficha web a mali-whatsapp. Desde aquí ningún lead nuevo queda solo en mali-whatsapp.

    - Listo cuando: durante una semana, cada ciclo nuevo de mali-whatsapp tiene su ciclo en ONE.
4. **Traer los 18.290 históricos** con la regla de abiertos viejos.

    - Listo cuando: 21.202 = 21.202 y la revisión de 20 fichas sale bien.
5. **mali-whatsapp deja de ser dueño del ciclo.** Panel corto junto al chat; se retiran la asignación en mali-whatsapp, el arbitraje de etapas y las filas leídas al vuelo.

    - Listo cuando: un cambio de etapa hecho en cualquiera de los dos sistemas se ve igual en ambos.

Cada fase se prueba con la base de pruebas real y luego en local. ONE y mali-whatsapp se publican juntos desde la fase 3.

## Decisiones tomadas

1. **Términos:** Fuente, Medio, Campaña o Detalle, Sistema y Canal, con el significado de la tabla del inicio.
2. **Fuentes:** no falta ninguna. La lista es editable en ONE.
3. **Prospectia:** la fuente sale de los atributos, no de las etiquetas. Sin atributos: «Directo» del 4 de junio a noviembre de 2026; «Sin dato» antes o en diciembre.
4. **Enlaces creados en ONE:** los recibe mali-whatsapp y los reconoce ONE. Medio «Enlace MALI ONE»; la Fuente y la Campaña se eligen en el enlace, y se crea un enlace por cada lugar donde se publica (anuncio o publicación orgánica).
5. **Ficha web:** es de ONE y deja de copiarse a mali-whatsapp como lead.
6. **Abiertos viejos:** se traen cerrados, con los días sin actividad.
7. **Asesores:** conversan en mali-whatsapp con un panel corto; la ficha completa vive solo en ONE.
8. **Asignación:** solo ONE. Por ahora permisiva; la regla final es estricta.
9. **Cambio de curso en Prospectia:** con el ciclo abierto es el mismo ciclo; si el ciclo está cerrado y la persona vuelve, se abre uno nuevo.
10. **Fuente de los enlaces actuales:** aprobada según la tabla de etiquetas. Presencial se junta con Impresos, y «redireccionamiento» no es fuente.
11. **Anuncios de TikTok a WhatsApp:** usan un enlace creado en ONE con Fuente TikTok, porque WhatsApp no avisa que vienen de un anuncio.
12. **Enlaces que llegan a Prospectia:** ONE también los reconoce en el primer mensaje.
13. **Acciones de coordinador:** abiertas a todo usuario de CRM Educación hasta que existan roles; el control por rol ya está escrito y se enciende con un cambio.

## Pendiente (no frena la fase 2)

- Confirmar con marketing si la pauta de Meta y TikTok se detuvo a fin de noviembre.
- Confirmar si los formularios de Meta se dejaron de usar: no entran a mali-whatsapp desde el 23 de septiembre.
- Confirmar con marketing si los anuncios de TikTok a WhatsApp ya usan enlaces creados en ONE; si no, desde ahora deberían.
