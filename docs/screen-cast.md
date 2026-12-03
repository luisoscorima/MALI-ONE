# Transmisión a pantallas (screen-cast)

> Changelog: [screen-cast-CHANGELOG.md](./screen-cast-CHANGELOG.md) · Fase 2 (control de pantallas): [screen-cast-fase-2.md](./screen-cast-fase-2.md) · Índice: [README.md](./README.md)

## Qué es

Gestiona **playlists**, **monitores** (tótems/quioscos/TVs) y **overrides de agenda** para la pared de pantallas del MALI. Las pantallas públicas cargan `/screen-cast?id={screenKey}` y se sincronizan por **WebSocket** (socket.io) con un reloj compartido.

## Cómo funciona

1. Un operador con módulo `screen_cast` crea playlists (ítems imagen/video con duración) y monitores con `screenKey` único.
2. Cada monitor apunta a una playlist base; opcionalmente hay `ScreenCastScheduleOverride` por rango de fechas.
3. El scheduler recalcula qué playlist aplica y emite sync a las pantallas conectadas.
4. El reproductor pide la configuración por HTTPS y se une al gateway (`join`,
   `heartbeat`, `status`, `ready`). Reintenta la configuración tras un fallo y
   revisa la agenda por HTTPS aunque la conexión WebSocket esté interrumpida.
5. Los videos gestionados se transmiten desde el proxy por rangos HTTP. La
   precarga de archivos completos y la espera por copias de otros monitores
   quedan fuera de la ruta de reproducción.
6. Soft-sync vía `play:tick` + drift local: corrige desfase entre hermanas **sin** interrumpir un video mid-play. Stills/GIF sí se reanclan mid-slot.
7. Medios: subida a S3 (`POST .../s3/upload`, ffmpeg normaliza MP4/MOV→H.264) o picker S3 acotado al prefijo `screen-cast`.

El service worker de `/screen-cast` intenta la red antes de consultar el respaldo
de arranque e imágenes. La configuración guardada se consulta únicamente tras
un fallo transitorio. Para recuperar un televisor que todavía tenga un worker
anterior, `/kiosk?id={screenKey}` abre el mismo reproductor fuera de su alcance.

## Sincronización de pantallas

Contrato común (`restartSync` en el gateway), usado por el admin y por las mutaciones de contenido:

| Disparador | Comportamiento |
|------------|----------------|
| **Sincronizar todos** (`POST /monitors/sync`) | `catchUpWhenUnchanged: true`. Si la firma de playlist cambió → reinicio con barrera (`playlist:sync` + `play:go`). Si no → reancla al reloj actual (`catchUp: true`). `force=1` fuerza reinicio. |
| **Editar playlist / ítems** (CRUD, reorder, duplicate) | Mismo contrato que el botón: `catchUpWhenUnchanged: true`. |
| **Sincronizar un monitor** | `catchUpScreen` — esa pantalla se reancla sin tumbar el muro. |
| **Auto desync** (watchdog) | Si hermanas difieren de índice o de `mediaTimeMs` (~1.2 s, racha + cooldown 4 min) → mismo catch-up que el botón (`force: false`). |
| **Sin pantallas conectadas** al reiniciar | Se invalida el reloj de esa playlist para no servir firma obsoleta al reconectar. |

Firma de playlist (`getPlaylistSignature`): `activo`, `crossfade`, `kenBurns` + ítems activos (`id`, tipo, duración, URL). Un rename solo no tumba el muro; un cambio de media sí.

**Video:** no seek mid-play en Tizen; el soft-tick no corta un clip en reproducción.  
**Imagen/GIF:** reportan `mediaTimeMs` (progreso local del slot); el player reprograma el avance con el reloj compartido y puede realinear Ken Burns si el desfase supera ~1.2 s.

## Código

- API: `apps/api/src/modules/screen-cast/` — `screen-cast.controller.ts`, `screen-cast.service.ts`, `screen-cast.gateway.ts`, `screen-cast-schedule.scheduler.ts`, `screen-cast-video.util.ts`
- Web admin: `apps/web/src/pages/screen-cast-admin-page.tsx` + componentes `screen-cast-*`
- Web player: `apps/web/src/pages/screen-cast-player-page.tsx`
- Shared DTOs: `packages/shared` (`ScreenCast*`)
- Core: `apps/api/src/core/s3` (storage); importa `S3ManagerModule` para listado

## UI

| Ruta | Uso |
|------|-----|
| `/admin/screen-cast` | Admin: playlists, ítems, monitores, agenda, sync |
| `/screen-cast?id={screenKey}` | Player kiosco (público) |
| `/kiosk?id={screenKey}` | Recuperación online fuera del service worker |

**Admin (`/admin/screen-cast`):**

- Pestañas vía `?tab=`:
  - `playlists` (default, se omite en la URL) — Listas de reproducción
  - `monitors` — Monitores
  - `schedule` — Programación
  - `preview` — Vista previa
- Los filtros de monitores viven en estado React y se conservan al cambiar de pestaña.
- **Ítem reportado** en Vista previa es la posición (`playbackIndex` / `playbackTotal`) que envía el monitor físico por WebSocket; se muestra fuera del marco del `iframe` de preview y no refleja el avance del reproductor embebido.

## API

Prefijo REST: `/api/screen-cast`

| Área | Endpoints |
|------|-----------|
| Público | `GET screens/:screenKey/config`, `GET media` |
| Playlists | CRUD + `duplicate` + ítems (`reorder`, `duplicate`) |
| Monitores | CRUD + `POST monitors/sync`, `POST monitors/:id/sync` |
| Agenda | CRUD `schedule-overrides` |
| S3 | `upload`, `config`, `buckets`, `objects`, `public-url` |

WebSocket (socket.io, path `/socket.io/`, namespace `/screen-cast`):
- Cliente → servidor: `join`, `heartbeat`, `status`, `ready`, `local`
- Servidor → cliente: `playlist:sync`, `playlist:updated`, `play:go`, `play:tick`

**Infra NPM:** requiere Websockets Support + timeouts largos en `/socket.io/` (ver [plataforma.md](./plataforma.md)). Una sola instancia de API (sin adapter Redis).

## Datos (Prisma)

- `ScreenCastPlaylist`, `ScreenCastPlaylistItem`
- `ScreenCastMonitor` (`screenKey`, orientación LANDSCAPE/PORTRAIT, `playlistId`, `lastSeenAt`)
- `ScreenCastScheduleOverride` (monitor + playlist + ventana temporal)

## Conexiones externas

| Sistema | Uso |
|---------|-----|
| **AWS S3** | Media de playlists (`AWS_S3_BUCKET` / `AWS_S3_SCREEN_CAST_*`); lectura pública opcional `S3_PUBLIC_READ` |
| **ffmpeg** | Normalización MP4/MOV → H.264 (preview Chrome + Tizen, menor peso) |
| **socket.io** | Sync en tiempo real pantallas ↔ API |
| **Nginx Proxy Manager** | Upgrade WebSocket hacia `mali-one-web` → API |

## Variables de entorno

```env
AWS_S3_BUCKET=mali-one-files
S3_PUBLIC_READ=false
AWS_S3_SCREEN_CAST_PREFIX=screen-cast
# AWS_S3_SCREEN_CAST_BUCKET=   # opcional, default = AWS_S3_BUCKET
# SCREEN_CAST_UPLOAD_MAX_MB=50
# FFMPEG_PATH=/usr/bin/ffmpeg
UPLOAD_MAX_MB=25
```

## Permisos

- Módulo de acceso: `screen_cast`
- Rutas admin autenticadas; config pública del player sin JWT (conocida por `screenKey`)

## Fase 2 (control de pantallas)

Implementado en local: telemetría, modo noche, recarga, puentes LAN y power
(WoL/MDC/Consumer WS). Diseño y checklist: [screen-cast-fase-2.md](./screen-cast-fase-2.md).
Agente: `apps/screen-cast-bridge`. Cáscara Tizen piloto: `apps/web/tizen-shell`.

## Relacionados

- [screen-cast-fase-2.md](./screen-cast-fase-2.md) — diseño fase 2 (on/off, inventario, bridge)
- [s3-manager.md](./s3-manager.md) — buckets / IAM
- [plataforma.md](./plataforma.md) — WebSocket en NPM

## Notas operativas

- **Upload de video:** MP4 y MOV se convierten a **H.264 MP4** con fast-start,
  YUV 4:2:0 y AAC si hay audio. El límite por MP4 publicado es de 10 MB. Cuando
  hace falta, se ajusta el bitrate según la duración y se puede reducir la
  resolución para guardar el clip completo dentro del límite. Las cargas con
  los mismos bytes comparten un enlace y un objeto S3. Las playlists guardan
  sus propios ítems y reutilizan el medio compartido.
- **Coalesce:** varias ediciones seguidas de la misma playlist se agrupan ~2.5 s en un solo reinicio (`RESTART_COALESCE_MS`).
- **Agenda / overrides:** el cron cada 15 s + timers exactos detectan cambio de playlist efectiva y llaman `applyScheduleTransition` (catch-up o sync). El gateway namespaced resuelve sockets con `namespace.sockets.get(id)`.
- Detalle evolutivo: [screen-cast-CHANGELOG.md](./screen-cast-CHANGELOG.md).
