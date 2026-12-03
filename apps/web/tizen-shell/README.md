# Cáscara Tizen (piloto fase 2a)

Widget mínimo (`.wgt`) que:

1. Pide `SCREEN_NORMAL` (anti-sleep).
2. Carga `webapis.js`.
3. Redirige top-level al player cloud `/screen-cast?id=…`.

## Empaquetar

Con Tizen Studio / CLI:

```bash
tizen package -t wgt -s <certificado> -- apps/web/tizen-shell
```

O zip del directorio como `.wgt` (config.xml + index.html) y firmar.

## Instalar en TV piloto

1. Developer Mode + IP del PC de empaquetado.
2. Instalar el `.wgt`.
3. Abrir con `?player=https://<host>/screen-cast?id=<screenKey>` una vez, o setear `localStorage.maliScreenCastUrl`.
4. Activar autorun de la última app / kiosco del modelo.
5. Ethernet + WoL si la sede usará fase 2b.

## Validar

Tras el redirect, en el player (debug HUD o admin):

- ¿`isTizenShell` / telemetría modelo·IP·MAC llegan?
- Si `window.tizen` desaparece → pasar a **bundle embebido** del build `/screen-cast`.
