# Screen Cast Bridge (fase 2b)

Agente LAN (Mini PC / Raspberry Pi) que se conecta **hacia** la API MALI por Socket.IO y ejecuta WoL / MDC / Consumer WS en la red local.

## Variables

```bash
export SCREEN_CAST_API_URL=https://tu-dominio.mali.pe
export SCREEN_CAST_BRIDGE_ID=...          # id del puente creado en admin
export SCREEN_CAST_BRIDGE_SECRET=...     # secreto one-time al crear/rotar
# opcional:
# export SCREEN_CAST_SOCKET_PATH=/socket.io/
```

## Arranque

```bash
pnpm --filter @mali-one/screen-cast-bridge install
pnpm --filter @mali-one/screen-cast-bridge start
```

## Notas

- Bridge y TV deben compartir L2/VLAN para Wake-on-LAN.
- MDC usa TCP 1515 (monitores comerciales). Modelos con TLS/PIN pueden requerir `@weejewel/samsung-mdc`.
- Consumer WS (8002): primero **Vincular TV** en admin y aceptar el popup en el control.
