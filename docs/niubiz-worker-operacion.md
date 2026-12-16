# Chromium en el worker de Tesorería

## Diagnóstico del 10 de diciembre de 2026

Ventas y PagoEfectivo comparten el login de Niubiz Comercio. En producción la API HTTP encola las solicitudes manuales y `BackgroundJobsWorkerService.dispatch` las entrega al worker. Los dos cron entran por los mismos servicios. Ventas corre cada 15 minutos y PagoEfectivo en los minutos 7, 22, 37 y 52 de cada hora de Lima cuando `NIUBIZ_SYNC_ENABLED=true`.

- En `apps/api/src/modules/treasury/niubiz-sync.service.ts`, `run` llama a `login` al comenzar y al renovar la sesión, con un máximo de tres logins por sincronización. En `niubiz-paycash.service.ts`, `run` llama a `loginForPayCash` al comenzar y al reintentar una consulta que recibe 401.
- `runLoginHelper` ejecuta un proceso Node de Finanzas. En `scripts/finance-runtime/niubiz-login.cjs`, `main` obtiene las credenciales con la CLI de Bitwarden, `withBrowser` crea Chromium y `portalLogin` obtiene la respuesta del portal. Las consultas posteriores de movimientos usan HTTP.
- Las otras referencias a Chromium corresponden a pruebas de interfaz y al sondeo manual `probe-niubiz-sales.cjs`. Mercado Pago ejecuta la CLI de la bóveda. QR y Screen Cast usan herramientas de imagen y vídeo. El único lanzador de Chromium identificado en la ruta del worker es el de Niubiz.

El informe registró 1.010 zombies de Chromium y un zombie de Node, y dos nuevos `headless_shell` después del reinicio. El PPID observado identifica al padre en el momento del muestreo. Como Node ocupaba el PID 1 del contenedor, pudo adoptar descendientes cuando murió su padre original. Faltan trazas históricas para atribuir esos PID a Ventas, PagoEfectivo o una ruta de error concreta.

## Corrección local

- El worker permite un login activo y otro en espera por proceso, compartidos entre ambos servicios. Un tercer solicitante recibe un error acotado. Cada sincronización mantiene además su bloqueo de base de datos por tipo de tarea.
- El helper abre un servidor de Playwright en loopback para obtener el proceso hijo real de Chromium. Al salir cierra página, contexto y servidor, y espera el evento de salida del hijo. Si el cierre falla o supera cinco segundos, solicita la terminación forzada al servidor de Playwright y espera la salida durante otros cinco segundos.
- La lectura de Vault y el trabajo del navegador comparten 145 segundos. Cada comando de Vault tiene hasta 25 segundos y las operaciones habituales de página hasta 30 segundos. El worker impone un límite exterior de 180 segundos al helper. El directorio temporal pertenece al worker para que pueda retirar los datos de Vault y los perfiles incluso si debe terminar el helper.
- La API y el worker llevan `init: true` en Compose. El init recoge los descendientes huérfanos del contenedor. El helper sigue siendo responsable de recoger a su propio hijo Chromium. [Referencia de Compose](https://docs.docker.com/reference/compose-file/services/#init)
- En los logs, buscar `niubiz_login_start` y `niubiz_login_end` por `task=sales|paycash` y `run`. Los eventos `niubiz_browser started`, `force_close` y `reaped` incluyen el PID interno. El fin de login informa duración y resultado. Solo se reenvían eventos y códigos admitidos. El token viaja por una tubería privada.

## Pruebas locales

Se compiló la API con `pnpm --filter @mali-one/api build` y se validó la combinación de Compose con `docker compose -f docker-compose.yml -f docker-compose.prod.yml config --quiet`.

La imagen Linux local `mali-one-api:latest` aportó Chromium y Playwright 1.56.1. Se montaron los scripts modificados y, para la prueba de los cron, el código recién compilado. Las pruebas usaron procesos reales con init, red exterior deshabilitada y respuestas sintéticas del portal. Para repetirlas desde PowerShell en la raíz del repositorio con esa imagen disponible:

```powershell
pnpm --filter @mali-one/api build
$tests = "type=bind,source=$PWD/scripts/finance-runtime,target=/opt/finance/tests,readonly"
$dist = "type=bind,source=$PWD/apps/api/dist,target=/app/apps/api/dist,readonly"
docker run --rm --pull=never --init --network none --mount $tests --entrypoint /opt/finance/node mali-one-api:latest /opt/finance/tests/niubiz-browser.test.cjs
docker run --rm --pull=never --init --network none --mount $tests --mount $dist --entrypoint /opt/finance/node mali-one-api:latest /opt/finance/tests/niubiz-schedule.test.cjs --observe
```

- En tres rondas de cinco casos se probaron login correcto, rechazo del portal, agotamiento del plazo, cierre bloqueado y muerte abrupta del helper por SIGKILL. Tras cada uno de los 15 casos se inspeccionó `/proc` en el contenedor y quedaron **cero navegadores y cero zombies**.
- En tres ciclos acelerados se invocaron juntos los dos manejadores `scheduled()`, con almacenamiento y respuestas de ventas simulados. Ambas tareas completaron el primer ciclo, registraron el rechazo esperado en el segundo y se recuperaron en el tercero. Al final de cada ciclo quedaron **cero navegadores y cero zombies**.
- La prueba de concurrencia lanza helpers Node, comprueba su orden, el rechazo por exceso de solicitudes, la liberación después de un fallo y de una respuesta malformada, el borrado de temporales y el filtrado de datos privados en los logs. Pasaron las cinco pruebas locales de login y parsers Niubiz. Con Node 24.23.0 de la imagen pasaron las mismas cinco y ocho pruebas de correo y eventos SES.

## Verificación en QA antes de promover

1. Recrear en QA ambos servicios con la imagen candidata. Confirmar `HostConfig.Init=true` en ellos y anotar hora, identificador de imagen y contador inicial. Probar acceso al Vault y login con cuentas de QA.
2. Observar al menos una hora con los dos cron habilitados. Registrar fecha y zona horaria, tarea, run, PID, duración y código. Incluir un acceso correcto, un fallo controlado de autenticación y un disparo manual concurrente. Correlacionar el PID **interno** de los logs con una muestra tomada dentro del mismo contenedor.
3. En el host Linux de QA, este comando de lectura permite ver los zombies en el instante de la muestra. Repetir durante la ventana y después de cada login. Los PID mostrados por `docker top` pertenecen al host.

   ```sh
   worker=$(docker compose -f docker-compose.yml -f docker-compose.prod.yml ps -q api-worker)
   docker top "$worker" -eo pid,ppid,stat,comm | awk 'NR > 1 && $3 ~ /^Z/ {print; n++} END {print "zombies =", n+0}'
   ```

4. Aceptar con cero zombies persistentes, cierre por cada navegador iniciado, reanudación después de un fallo y sincronizaciones con resultados esperados. Si crece el contador, conservar los logs y el árbol de procesos antes de reiniciar. Promover a producción en una ventana autorizada tras verificar QA.

## Plan de Node, imágenes y almacenamiento

1. **Runtime.** La candidata de API y worker usa Node 24.24.0 Bookworm slim fijado por digest para compilación, aplicación y Finanzas. El frontend usa Node 20 Alpine durante su compilación y Nginx al servir. AWS sitúa en enero de 2027 el fin del soporte de Node 20 para nuevas versiones del SDK v3. [Calendario de AWS](https://aws.amazon.com/blogs/developer/aws-sdk-for-javascript-aligns-with-node-js-release-schedule/) · [Versiones de Node](https://nodejs.org/en/about/previous-releases)
2. **Compatibilidad en QA.** Verificar el rol temporal, carga y lectura de un objeto de prueba en S3, envío al simulador SES y recepción, persistencia y confirmación del evento SQS. [Procedimiento AWS del proyecto](./aws-runtime-role.md)
3. **Tamaño.** La imagen instala Chromium Headless Shell, usa el FFmpeg de Debian y hereda un único binario de Node. La etapa final copia dependencias de ejecución desde una instalación con lockfile congelado. Prisma y `tsx` quedan disponibles para migraciones y seeds. El contexto excluye artefactos de `tmp/` y vistas previas locales.
4. **Publicación y reversión.** Construir una vez por versión y reutilizar la misma referencia inmutable para API y worker. Conservar la versión activa y al menos las dos últimas verificadas. Registrar digest y compatibilidad de esquema. Ensayar la vuelta al digest anterior en QA. Medir espacio compartido con `docker system df -v` antes de presupuestar dos copias completas.
5. **Disco.** En el servidor, tomar una línea base con `df -h`, `docker system df -v`, `docker buildx ls` y `docker buildx du` sobre el builder efectivo. Comparar tras varios despliegues y al día siguiente para verificar la política de GC y el valor reportado de `defaultKeepStorage=25GB`. Proponer revisión semanal de caché recuperable antigua y de tags fuera de retención, excluyendo volúmenes y versiones de reversión. Como umbrales iniciales, alertar al 80 % y escalar al 90 % del disco. Calibrarlos con el espacio libre necesario para una compilación. [Recolección de caché de BuildKit](https://docs.docker.com/build/cache/garbage-collection/)

## Resultado local de Node 24

`docker image inspect` midió 2.804.338.613 bytes en la referencia local `mali-one-api:latest` y 1.975.550.535 bytes en la candidata `mali-one-api:node24-local` con Node 24.24.0. Son 828.788.078 bytes menos (29,6 %). La referencia se conservó. Compose resuelve API y worker a la misma imagen con `MALI_API_IMAGE`, y ambos roles de prueba arrancaron desde el mismo ID. Los navegadores en `/opt/finance/browsers` pasaron de 924 a 328 MiB. El directorio `/app/node_modules` pasó de 742 a 650 MiB.

La candidata superó las 144 pruebas compiladas de API, incluidas las integraciones de CRM, SES y MaliChimp con PostgreSQL desechable. También se verificaron el seed de widgets, readiness de ambos roles con PostgreSQL y Redis, QR en PNG y EPS, Sharp, transcodificación y medición de vídeo, y carga de los clientes S3, SES y SQS. Pasaron los 15 casos Linux y los tres ciclos acelerados de Niubiz, con cero zombies al final de cada caso y ciclo.

### Instalación de Tesorería desde cero (16 de diciembre de 2026)

La migración `20261118050000_treasury_niubiz_source_default` prepara la fuente Niubiz antes del catálogo histórico. Usa el valor predeterminado de 60 minutos exigido por `TreasurySource_hourly_check`. El cron de Ventas y PagoEfectivo sigue ejecutándose cada 15 minutos. Si ya hay una fuente Niubiz o el catálogo se aplicó correctamente, esta migración no cambia los datos.

En PostgreSQL 16 local se verificaron la instalación completa en una base vacía con esquema `public`, los cinco comercios, la repetición sin pendientes y la conservación de fuentes configuradas o retiradas. Si un intento anterior quedó fallido, comprobar primero el error y el estado de las tablas. En la prueba local, tras confirmar la violación de `TreasurySource_hourly_check` y la reversión del SQL fallido, se marcó solo ese intento de `20261118060000_treasury_target_catalog` como revertido y se volvió a ejecutar `migrate deploy`. Una instalación con el catálogo aplicado no requiere ese paso.
