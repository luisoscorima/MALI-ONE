# Instrucciones para agentes (Codex, Claude y otros)

## Reglas del dueño del repo

- **Nunca hacer commit, push ni PR.** Dejar todos los cambios en local, sin commitear.
- **Probar cada cambio en local** antes de darlo por terminado. Nunca tocar la base ni los servicios de producción.
- Responder y documentar en español.
- Cambios mínimos: reutilizar lo que ya existe en el código antes de escribir algo nuevo.

## Trabajo en curso: CRM Educación, de dónde viene cada lead

- Estado del flujo y lo que falta: [docs/crm-educacion.md](docs/crm-educacion.md)
- Reglas de negocio: [docs/crm-educacion/negocio.md](docs/crm-educacion/negocio.md)
- Código, integraciones, publicación y pruebas: [docs/crm-educacion/tecnico.md](docs/crm-educacion/tecnico.md)
- El trabajo también toca el repo `C:\Users\LUIS GUSTAVO\Documents\PROYECTOS ANGULAR\mali-whatsapp`.

Reglas de la propuesta que no se rompen: solo ONE decide la etapa, el asesor, la venta y el pago; la captación de un ciclo
no se edita; nada se borra al migrar.

## Pruebas

En `apps/api`:

- `npm run test:crm-educacion`: pruebas unitarias del CRM Educación (`node --test` con `tsx`)
- `npm run test:crm-educacion:integration`: necesita la base local
- Los tests nuevos se agregan a la lista del script correspondiente en `apps/api/package.json`
