# Screen Cast — Fase 2: control de pantallas

> Padre: [screen-cast.md](./screen-cast.md) · Changelog: [screen-cast-CHANGELOG.md](./screen-cast-CHANGELOG.md)

Documento de diseño. **Implementación en curso (local, sin desplegar).** La **fase 1** ya cubre contenido, sync multi-pantalla, offline y agenda. La **fase 2** añade **control operativo del dispositivo**: saber qué TV es, dónde está en la red, forzar recarga / modo noche y, cuando haga falta, **encender y apagar físicamente**.

## Objetivo

Dar al operador mucho control sobre cada monitor desde `/admin/screen-cast`, sin depender de MagicINFO ni de abrir puertos en el router del local:

| Capacidad | Para qué |
|-----------|----------|
| Telemetría (modelo, IP, MAC, firmware) | Inventario y diagnóstico sin ir físico a cada TV |
| Modo noche (soft off) | Pantalla negra + mute/pausa, **sin** cortar red ni sync |
| Recarga forzada | Recuperar player colgado o aplicar shell nuevo |
| Encendido físico (WoL) | Arrancar la TV desde el panel |
| Apagado físico (MDC / API Samsung) | Cortar corriente de pantalla al cierre del local |
| Estado y acks | Distinguir “noche suave” vs “apagada de verdad / sin red” |

## Principios (no negociables)

1. **No reinventar el player.** Contenido, Socket.IO `/screen-cast`, Service Worker y sync de fase 1 se mantienen.
2. **No iframe + segundo WebSocket.** El `.wgt` Tizen no envuelve la web en un iframe ni abre un canal WS paralelo de playlists.
3. **Admin manda por REST** (JWT + módulo `screen_cast`); el gateway **emite** a players/bridges. No hace falta `role: admin` en Socket.
4. **Soft ≠ físico.** Modo noche y apagado físico son acciones distintas en UI y en protocolo.
5. **Un puente por sede** (cuando exista), autenticado con secreto de sitio — **nunca** con el `screenKey` público del player.

## Arquitectura

```
┌─────────────────────┐     REST (JWT)      ┌──────────────────────┐
│  Admin screen-cast  │ ─────────────────► │  API NestJS          │
│  (panel)            │                    │  ScreenCastService   │
└─────────────────────┘                    │  ScreenCastGateway   │
                                           └──────────┬───────────┘
                      Socket.IO /screen-cast          │
          ┌───────────────────────────┬───────────────┘
          ▼                           ▼
┌─────────────────────┐     ┌─────────────────────┐
│  Player (fase 1)    │     │  Bridge LAN (2b)    │
│  /screen-cast?id=   │     │  Mini PC / RPi      │
│  + cáscara Tizen    │     │  WoL + MDC/Consumer │
│  (telemetría, sleep)│     │  WSS saliente       │
└─────────────────────┘     └─────────────────────┘
```

- **Capa cloud:** player web actual + telemetría + blackout/reload.
- **Capa física (opcional por sede):** agente local con conexión **saliente** WSS a la nube (sin port-forward). Tailscale/Cloudflare Tunnel solo para **mantenimiento SSH**, no para el camino crítico de power.

## Fases de entrega

### Fase 2a — Control blando + inventario (sin hardware extra)

Valor inmediato: ver IP/modelo/MAC, modo noche, recargar. No requiere Mini PC.

1. Extender modelo `ScreenCastMonitor` con telemetría y estado soft.
2. Player envía `player:telemetry` en connect/heartbeat (si corre en Tizen, con APIs nativas).
3. Admin: columnas/detalle de IP, MAC, modelo, última telemetría.
4. REST → gateway → player: `screen:blackout`, `screen:reload`.
5. UI admin: “Modo noche” / “Recargar” por monitor (y opcionalmente por lote).
6. Cáscara Tizen fina (anti-sleep + telemetría), sin iframe.

### Fase 2b — Encendido / apagado físico

Para sedes que exijan power real al abrir/cerrar.

1. Modelo de **sede/puente** + vínculo monitor ↔ bridge.
2. Config de control por monitor: protocolo, IP, MAC, token cifrado.
3. Agente `bridge` en LAN (Node u otro), WSS saliente, eventos `screen:power` + `bridge:power-ack`.
4. Admin: “Encender” / “Apagar físico”, estados y errores (`TOKEN_REQUIRED`, etc.).
5. Dual protocolo: **MDC** (comercial) y **CONSUMER_WS** (TV doméstica).

## Datos (Prisma — propuesto)

Campos nuevos en `ScreenCastMonitor` (nombres orientativos):

| Campo | Uso |
|-------|-----|
| `deviceModel` | Modelo TV (telemetría) |
| `deviceFirmware` | Firmware si está disponible |
| `lanIp` | Última IP reportada |
| `macAddress` | MAC (WoL / inventario) |
| `isTizenShell` | Si corre dentro de cáscara `.wgt` |
| `lastTelemetryAt` | Último reporte hardware |
| `blackout` | Modo noche activo (deseeado / último ack) |
| `powerState` | `UNKNOWN` \| `ON` \| `SOFT_OFF` \| `POWERING_OFF` \| `OFF` \| `POWERING_ON` (transiciones al recibir ack; ver idempotencia) |
| `controlProtocol` | `NONE` \| `MDC` \| `CONSUMER_WS` |
| `controlAuthTokenEnc` | Token Samsung cifrado (solo CONSUMER_WS) |
| `bridgeId` | FK al puente de la sede (2b) |

Nuevo (fase 2b):

- `ScreenCastBridge` — `siteId`/`name`, `bridgeSecretHash`, `lastSeenAt`, estado online.
- Relación: varios monitores → un bridge (misma LAN).

> Las MAC se recolectan en **2a** vía telemetría Tizen para no ir local por local cuando llegue WoL.

## Protocolo Socket.IO (`/screen-cast`)

Se **amplía** el namespace actual. No se crea otro servidor WS.

### Handshake / actores

| Actor | Auth | Notas |
|-------|------|--------|
| `player` | `screenKey` (como hoy) | Sigue siendo el kiosco público |
| `bridge` | `bridgeId` + `bridgeSecret` | Solo 2b; secreto rotativo, no `screenKey` |

El admin **no** se autentica en este namespace para mandar órdenes.

### Eventos nuevos

| Dirección | Evento | Payload (resumen) |
|-----------|--------|-------------------|
| Player → Gateway | `player:telemetry` | `{ model, firmware?, ip, mac, isTizenShell }` en connect y heartbeats |
| Gateway → Player | `screen:blackout` | `{ enabled: boolean }` — overlay `#000`, pausa/mute, socket y sync vivos |
| Gateway → Player | `screen:reload` | `{ hard?: boolean }` — `location.reload()`; `hard` puede pedir bypass/limpieza SW |
| Gateway → Bridge | `screen:power` | `{ monitorId, action: 'ON'\|'OFF', mac, ip, protocol, token? }` |
| Bridge → Gateway | `bridge:power-ack` | `{ monitorId, action, result: 'SENT'\|'FAILED'\|'TOKEN_REQUIRED', detail? }` |
| Gateway → Bridge | `bridge:pair-tv` | `{ monitorId, ip, mac, timeoutMs: 45000 }` — inicia pairing CONSUMER_WS |
| Bridge → Gateway | `bridge:pair-ack` | `{ monitorId, status: 'PAIRED'\|'TIMEOUT'\|'FAILED', token? }` |
| Bridge → Gateway | `bridge:heartbeat` | presencia del puente |

Eventos de fase 1 (`join`, `heartbeat`, `status`, `ready`, `local`, `playlist:*`, `play:*`) **no cambian de semántica**.

## API REST (propuesto)

Prefijo existente `/api/screen-cast`, módulo `screen_cast`:

| Método | Ruta | Efecto |
|--------|------|--------|
| `POST` | `monitors/:id/blackout` | `{ enabled }` → emite `screen:blackout` |
| `POST` | `monitors/:id/reload` | `{ hard? }` → emite `screen:reload` |
| `POST` | `monitors/:id/power` | `{ action: 'ON'\|'OFF' }` → resuelve bridge + emite `screen:power` (2b) |
| `GET` | `monitors/:id` / listado | Incluye telemetría y estados de control |
| `POST` | `bridges` / pair / rotate-secret | Alta y rotación de puentes (2b) |
| `POST` | `monitors/:id/link-tv` | Dispara `bridge:pair-tv` (timeout ~45 s); guarda token si `bridge:pair-ack` = `PAIRED` |

Sync de contenido (`POST monitors/sync`, etc.) se mantiene igual.

### Pairing CONSUMER_WS (“Vincular TV”)

En Smart TV Samsung de consumo, la primera conexión del bridge al puerto **8002** muestra un popup (“Permitir que [Dispositivo] se conecte”). El **token no llega** hasta que alguien pulsa Permitir con el control; el diálogo del TV **expira ~30 s**.

Flujo obligatorio:

1. Operador en admin pulsa **Vincular TV** (técnico frente a la pantalla).
2. API emite `bridge:pair-tv` al puente de esa sede (`timeoutMs: 45000`).
3. Bridge abre WS al TV y espera `ms.channel.connect` con `data.token`.
4. Bridge responde `bridge:pair-ack`:
   - `{ status: 'PAIRED', token }` → API cifra y persiste en `controlAuthTokenEnc`.
   - `{ status: 'TIMEOUT' }` → UI: “No se aceptó a tiempo; vuelve a intentar”.
   - `{ status: 'FAILED', … }` → error de red/IP/protocolo.
5. UI del admin muestra cuenta atrás (~45 s) y no permite un segundo pairing en paralelo sobre el mismo monitor.

Sin token persistido, `screen:power` OFF por CONSUMER_WS debe devolver `TOKEN_REQUIRED` y empujar a “Vincular TV”.

### Idempotencia de apagado (`bridge:power-ack`)

Al enviar `POWER_OFF` (MDC o CONSUMER_WS), la placa de red de la TV suele caer **al instante**, pero el heartbeat del player puede tardar **2–3 s** en desaparecer. Además, en muchos modelos de consumo `KEY_POWER` es un **toggle**: un segundo “Apagar” mientras aún “parece online” **vuelve a encender**.

Reglas:

1. En cuanto el gateway recibe `bridge:power-ack` con `result: 'SENT'` y `action: 'OFF'`, persistir `powerState = POWERING_OFF` (luego `OFF`) y reflejarlo **ya** en la UI (“Apagando…” / “Apagado”), sin esperar a que caiga el socket del player.
2. Mientras `POWERING_OFF` / `OFF` (o hasta cooldown corto tras ack), **deshabilitar** el botón Apagar físico de ese monitor.
3. No reinterpretar un heartbeat rezagado del player como “sigue encendida y hay que apagar otra vez”; el ack del bridge manda sobre la telemetría residual unos segundos.
4. `POWER_ON` + ack `SENT` → `POWERING_ON` y deshabilitar Encender hasta telemetría/`ON` o timeout.

## Cáscara Tizen (`.wgt`)

### Qué hace

- Anti-suspensión nativa (`tizen.power`).
- Lee modelo / IP / MAC (`webapis` + `systeminfo`) y las expone al player (`window` bridge o el mismo origen).
- Arranca el **mismo** player de fase 1 (sin iframe de playlists).

### Empaquetado

| Enfoque | Pros | Contras |
|---------|------|---------|
| **Redirect top-level** a `https://…/screen-cast?id=` | Actualizar player sin re-firmar `.wgt` | Puede **perder** APIs nativas tras el redirect; hay que validar en TV real |
| **Bundle embebido** del build `/screen-cast` | Máxima resiliencia offline + APIs nativas | Hay que reempaquetar/firmar al publicar player |

Recomendación: empezar por **redirect** en un piloto; si `window.tizen` / `webapis` no sobreviven, pasar a bundle embebido o híbrido (shell local mínimo + assets cloud).

El frontend actual detecta Tizen (`window.tizen`) y llama a un `initTizenHardware()` que aporta telemetría al handshake Socket.IO. Cargar `$WEBAPIS/webapis/webapis.js` solo cuando exista el entorno Tizen.

### Operación TV

- Developer Mode / certificado para instalar.
- Autorun última app (o política de kiosco del modelo comercial).
- Ethernet + Wake on LAN activado si la sede usará 2b.

## Bridge LAN (fase 2b)

- Corre en Raspberry Pi / Mini PC / PC del local, **siempre encendido**.
- Conexión **saliente** WSS al gateway (mismo path socket.io o endpoint dedicado de bridge).
- **POWER_ON:** paquete mágico WoL a la MAC del monitor (mismo L2/VLAN que la TV).
- **POWER_OFF:**
  - **MDC** (TCP 1515): monitores comerciales Samsung (QB/QM/QH). Sin popup en pantalla; preferido.
  - **CONSUMER_WS** (8002): Smart TV de consumo; requiere pairing previo (ver arriba); token reinyectado en cada `screen:power`.
- Responde siempre con `bridge:power-ack` (y `bridge:pair-ack` en vinculación) para la UI.
- Tratar power como **comando con ack inmediato** a estado intermedio (`POWERING_*`), no como “esperar a que el player deje de hacer heartbeat”.

### Dos capas: protocolo TV vs adaptador MALI

| Capa | Qué es | Política |
|------|--------|----------|
| **Nube ↔ Bridge** | Socket.IO (`screen:power`, `bridge:pair-tv`, acks) | **Nuestro** (contrato de este documento) |
| **Bridge ↔ TV** | CONSUMER_WS 8002 / MDC 1515 | **No reinventar** — libs open-source (mismas que usa Home Assistant / Homebridge / Node-RED) |
| **Adaptador interno del bridge** | ~100 líneas que traducen órdenes MALI → lib | **Sí, propio** — timeouts 45 s, acks garantizados, token en memoria; si cambia la lib o el firmware, solo se toca aquí |

MDC no es “un texto por TCP”: cabeceras `0xAA`, checksum, TLS+PIN en monitores nuevos. CONSUMER_WS usa certs autofirmados, app name en Base64 y `ms.channel.connect` para el token. Esas trampas ya las resolvieron las libs; no hay que rehacerlas.

### Librerías de facto (evaluar al implementar 2b)

**CONSUMER_WS (puerto 8002)**

| Librería | Lenguaje | Estado | Veredicto MALI |
|----------|----------|--------|----------------|
| `samsung-tv-ws-api` (xchwarze) | Python ≥ 3.10 | La más completa/mantenida; async/sync, tokens, certs, modelos recientes | Mejor opción técnica si el agente puede ser Python |
| `samsung-tv-remote` (Toxblh; antes `samsung-tv-control`) | Node / TypeScript | Sigue actualizado; WoL, tokens, tipos TS | Ideal si el bridge es TypeScript (mismo ecosistema NestJS). Validar bien el retorno del token en pairing |
| `samsungtvws` | Python | Derivado PyPI, menos actividad | Preferir `samsung-tv-ws-api` |

**MDC comercial (TCP 1515)**

| Librería | Lenguaje | Estado | Veredicto MALI |
|----------|----------|--------|----------------|
| `samsung-mdc` (vgavro) | Python (asyncio) | MDC v15, muchos comandos, TLS/PIN, status real, reintentos | Referencia si hay QB/QM/QH modernos con TLS |
| `@weejewel/samsung-mdc` | Node.js | Ligera; power state, on/off, PIN, WoL | Suficiente en Node si solo hace falta energía/estado (no los 84 comandos) |

**Elección de stack del agente (decidir en 2b):**

- **Un solo lenguaje (TypeScript/Node):** `samsung-tv-remote` + `@weejewel/samsung-mdc` — alinea con NestJS.
- **Máxima madurez en hardware difícil:** `samsung-tv-ws-api` + `samsung-mdc` (vgavro) — motor habitual detrás de Home Assistant; en RPi con `python-socketio` suele ser liviano.

Alternativa avanzada: usar esas libs como referencia y un wrapper mínimo propio (`ws` + `net`) solo si hace falta control extremo de timeouts/pairing; **no** como primer paso.

Revisar licencia y ritmo de mantenimiento del paquete elegido al implementar.

## UI admin (comportamiento deseado)

Por monitor (y acciones en lote cuando aplique):

- Badge online (como hoy) + **IP / MAC / modelo** visibles.
- **Modo noche** — soft; copy claro: “pantalla negra, sigue en red”.
- **Recargar player**.
- **Vincular TV** (solo CONSUMER_WS sin token) — cuenta atrás 45 s; copy: “Acepta el permiso en el televisor ahora”.
- **Encender** / **Apagar físico** — solo si hay bridge online y protocolo configurado; copy: “sin red hasta el próximo encendido”.
- Tras ack `SENT` de apagado: estado **Apagando / Apagado** al instante y botón Apagar bloqueado (evitar doble toggle `KEY_POWER`).
- Historial corto o toast con último ack (`SENT`, `FAILED`, `TOKEN_REQUIRED`, `TIMEOUT` de pairing).

No mezclar el botón de sync de playlist con power.

## Seguridad

- `screenKey` sigue siendo secreto compartido **débil** del player público; no autoriza power.
- Bridge: secreto por sitio, hasheado; rotación desde admin.
- Tokens CONSUMER_WS: cifrados en reposo; nunca en logs ni en el cliente admin en claro.
- Power y blackout: solo usuarios con módulo `screen_cast`.
- Una instancia API (como hoy); si más adelante hay varias, el adapter Redis del gateway deberá incluir bridges.

## Fuera de alcance (por ahora)

- Captura de pantalla / remote desktop de la TV.
- Sustituir MagicINFO feature-por-feature (CMS nativo Samsung, sensores, etc.).
- Abrir puertos inbound en el router del cliente para MDC/WoL desde internet.
- Redis multi-instancia (sigue valiendo la nota de fase 1).

## Orden de implementación sugerido

1. Migración Prisma telemetría + `blackout` en `ScreenCastMonitor`.
2. `player:telemetry` + persistencia en gateway/service.
3. Admin: mostrar IP/MAC/modelo.
4. REST blackout/reload + handlers en player (overlay + reload).
5. Piloto cáscara `.wgt` + anti-sleep + telemetría real en una TV.
6. Modelo bridge + auth + `screen:power` / `bridge:power-ack` (estados `POWERING_*`, anti doble-apagado).
7. Agente LAN (WoL + MDC primero; CONSUMER_WS después).
8. Pairing CONSUMER_WS: `bridge:pair-tv` / `bridge:pair-ack` (timeout 45 s), cifrado de token + UX “Vincular TV”.

## Criterios de hecho

**2a**

- [ ] Listado admin muestra IP, MAC y modelo actualizados por heartbeat.
- [ ] Modo noche enciende/apaga overlay en la TV sin desconectar Socket ni romper sync al volver.
- [ ] Recargar recupera un player colgado desde el panel.
- [ ] Documentado qué TVs piloto usan cáscara Tizen y si redirect o bundle.

**2b**

- [ ] Encender por WoL desde admin con bridge online.
- [ ] Apagar por MDC (o CONSUMER_WS con token persistido) y ver ack en UI.
- [ ] Tras `power-ack SENT` OFF, la UI muestra Apagando/Apagado de inmediato y no permite un segundo Apagar (no re-enciende por toggle).
- [ ] “Vincular TV”: popup aceptado → `PAIRED` + token guardado; sin aceptar → `TIMEOUT` en ≤45 s.
- [ ] Tras apagado físico, monitor queda OFF/offline; tras WoL + autorun, vuelve a telemetría y playlist.

## Relacionados

- [screen-cast.md](./screen-cast.md) — fase 1 (contenido y sync)
- [plataforma.md](./plataforma.md) — WebSocket / NPM
