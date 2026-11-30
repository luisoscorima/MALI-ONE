# Adaptar el layout de Screen Cast a MALI ONE

Base del plan · `812c9365a8a25db91e963243886bae0cc9c19583`

## Evidencia

- La ruta `/admin/screen-cast` se renderiza dentro de `AppLayout`. `ScreenCastAdminPage` muestra Listas de reproducción, Monitores y Programación en una sola pestaña de Configuración. `?tab=preview` abre Vista previa. Fuentes: `apps/web/src/App.tsx` y `apps/web/src/pages/screen-cast-admin-page.tsx`.
- La tabla de monitores ya dispone de búsqueda, filtros, estados y acciones. El botón de sincronización cambia de alcance según los filtros. El calendario mensual usa `America/Lima` y muestra los eventos en todos los días que abarcan. Fuentes: `apps/web/src/pages/screen-cast-admin-page.tsx` y `apps/web/src/components/screen-cast-schedule-panel.tsx`.
- Vista previa carga el reproductor con la clave y la orientación del monitor. La administración ya recibe el estado de conexión, el ítem reportado y la programación activa. Fuentes: `apps/web/src/pages/screen-cast-admin-page.tsx` y `packages/shared/src/index.ts` (`ScreenCastMonitorDto`).
- De la maqueta `deepseek_html_20261130_ffedd5.html` se toma el buscador junto a la acción de crear, la agrupación de contenido y transiciones, y la composición del visor con un panel lateral. La evaluación se hizo sobre el HTML y el código actual. La densidad y la distribución se validarán en navegador durante la implementación.

## Decisión de diseño

Conservar Configuración y Vista previa como pestañas principales. Añadir accesos dentro de Configuración, facilitar la búsqueda de playlists y dar al reproductor un espacio propio junto a los datos del monitor. Implementar en `apps/web/src/pages/screen-cast-admin-page.tsx` con `PageHeader`, `Tabs`, `Button`, `Input`, `Label`, `Table` y `TableShell`. Usar los colores semánticos del tema y el ancho disponible dentro de `AppLayout`.

## Cambios en orden de implementación

### 1. Accesos dentro de Configuración

- Debajo de las pestañas principales, añadir una navegación local con los enlaces **Listas de reproducción**, **Monitores** y **Programación**. Usar anclas a las secciones existentes, por ejemplo `#sc-playlists`, `#sc-monitors` y `#sc-schedule`. El destino debe quedar visible y recibir el foco al activar el enlace con teclado. Permitir que los enlaces ocupen más de una línea en anchos estrechos.
- Conservar la pila de secciones y montar `ScreenCastSchedulePanel` como hasta ahora. Mantener el calendario mensual, la edición por día, los rangos de varios días y la hora de Lima. Conservar `?tab=preview` y los saltos existentes desde Monitores a la vista previa y al editor de playlist.

### 2. Playlists y monitores

- Añadir **Buscar playlist** junto a **Nueva playlist**. Aplicar una búsqueda local por nombre que ignore mayúsculas y espacios iniciales y finales. Filtrar únicamente las filas de la tabla de playlists. Con búsqueda activa y cero coincidencias, mostrar **Sin coincidencias** y permitir limpiar el campo. Con cero playlists guardadas, reutilizar el estado vacío existente.
- Mantener el editor en su diálogo actual. Dar prioridad visual al bloque de **Ítems** y agrupar los dos controles existentes bajo **Transiciones**. Reutilizar `SettingSwitchInline`, `SortablePlaylistItemCard` y `ScreenCastMediaUrlField`. Conservar los disparadores y las confirmaciones actuales de guardado, reordenamiento y salida con cambios pendientes.
- Mantener la tabla de Monitores. En la celda de estado, mostrar primero la conexión, luego la última conexión, y dar su propia línea a la programación activa y a los errores cuando existan. Reutilizar `OnlineStatusBadge`, `ScheduleActiveBadge` y `MonitorPlaybackError`. Conservar columnas, contadores, filtros y acciones, incluido el enlace de recuperación. El botón de sincronización sigue junto a los controles de Monitores y usa exactamente el conjunto que indica su etiqueta.

### 3. Vista previa por monitor

- Mantener el selector de monitor encima del visor. Presentar el reproductor en la columna principal y **Estado del monitor** en una columna secundaria cuando el contenedor tenga espacio. En anchos estrechos, apilar el selector, el reproductor y el estado, en ese orden. Conservar el marco negro y las relaciones 16:9 y 9:16 configuradas por monitor.
- En el panel de estado, mostrar la playlist de programación activa a partir de `scheduleActive.playlistName` cuando exista, junto con `ScheduleActiveBadge`. En los demás casos, mostrar la playlist asignada o **Sin playlist asignada**. Reutilizar el estado de conexión y los errores. Mostrar **Ítem reportado** con su posición cuando el monitor esté conectado y los datos de reproducción sean válidos. Esa posición viene del monitor y queda fuera del marco del visor.
- Mantener el `iframe`, su URL con `preview=1`, la clave que controla su recarga y sus permisos actuales. La selección y la recarga mantienen el comportamiento existente. El estado vacío sigue indicando que se necesita crear un monitor.

## Alcance

El cambio se aplica al panel administrativo `/admin/screen-cast`. El prototipo interactivo, el editor lateral permanente, las tarjetas como vista principal de monitores, el calendario semanal y los controles manuales de reproducción quedan fuera de este plan. La implementación consume los contratos existentes del reproductor, la API, la sincronización, S3 y la agenda.

## Validación de la implementación

- Abrir la ruta base y `?tab=preview` directamente. Recorrer los accesos con teclado y comprobar el destino y el foco. Desde una fila de Monitores, abrir su playlist y su vista previa, y verificar que se abra la selección correcta.
- Buscar una playlist con un nombre parcial y con cero coincidencias. Limpiar el campo y comprobar que reaparecen todas las filas. Verificar la creación, la edición, la vista previa de un medio, la selección desde S3, el reordenamiento y la salida con cambios pendientes en un entorno de prueba.
- Probar la sincronización individual, la de todos y la de un subconjunto filtrado con monitores de prueba. Confirmar los destinatarios y comprobar las acciones de copiar URL normal y de recuperación. Revisar en el calendario un evento de varios días y el horario de Lima.
- Revisar en tema claro y oscuro, con contenedor ancho y estrecho. Probar monitores en ambas orientaciones, nombres largos, desconexión, error de reproducción, programación activa y ausencia de datos. Comprobar que el visor conserve su proporción y que la página no tenga desbordamiento horizontal fuera de los contenedores que ya desplazan tablas.
- Ejecutar `pnpm --filter @mali-one/web build` y `pnpm --filter @mali-one/web test:screen-cast-sw`. El build debe terminar correctamente y las pruebas existentes del reproductor deben pasar. La comprobación de navegación y layout se hace en navegador.

## Límite de la implementación

Si una propuesta requiere modificar el contrato del reproductor o inventar telemetría, dejar esa propuesta fuera y completar los cambios de presentación que sí se sostienen con los datos actuales.

## Documentación

Tras validar la implementación, actualizar la sección **UI** de `docs/screen-cast.md` con los accesos de Configuración y el significado de **Ítem reportado** en Vista previa.
