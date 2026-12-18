# Catálogo Educación (catalog-educacion)

> Changelog: [catalog-educacion-CHANGELOG.md](./catalog-educacion-CHANGELOG.md) · Índice: [README.md](./README.md)

## Qué es

CRUD de áreas, cursos, programas, sedes, distritos y **estados de lead** usados por enlaces WhatsApp, widgets y CRM Educación.

## Cómo funciona

El admin mantiene catálogos en Postgres; opciones se exponen a otros módulos. **Destino:** catálogo de etapas comerciales en ONE como verdad (`GET /api/crm-educacion/commercial-stages`), con sync/espejo hacia mali-whatsapp mientras WA siga escribiendo etapas (facade UX). Hoy el CRUD operativo de `estados-lead` aún se refleja desde WA; ONE ya publica el listado destino para bandeja/ficha.

## Cómo se distribuyen los cursos

| Línea | Código | Qué tiene | Disponibilidad |
|-------|--------|-----------|----------------|
| Cursos de Arte | `CAC-XXXX-M-MMAA` | 48 cursos | SIGE (copia cada 15 min; si SIGE no conecta se usa la última) |
| EP · Diseño y Comunicaciones | `DCC-XXXX-M-VVVV` | 37 cursos, con versión | Interruptor «En CRM» |
| EP · Cursos Libres (área «Arte y Cultura») | `ACL-XXXX-M-MMAA` | 25 cursos, con mes y año de inicio | Interruptor «En CRM» |
| EP · Programa de Gestión Cultural | `ACP-PEGC-M-VVVV` | El programa agrupa 13 de los Cursos Libres | Interruptor «En CRM» |

Un curso del programa vendido por separado es un Curso Libre (`ACL`).

## Código

- `apps/api/src/modules/catalog-educacion/`
- Web: `catalog-educacion-page.tsx`

## UI

| `/admin/catalogo-educacion` | Catálogo |

## API

Prefijo `/api/educacion-catalog`: options, cursos, programas, areas, distritos, sedes, estados-lead (CRUD).

## Datos (Prisma)

- `EducacionCatalogArea`, `EducacionCatalogCurso`, `EducacionCatalogPrograma`, `EducacionCatalogProgramaCurso`
- `EducacionCatalogSede`
- Distritos/sedes widget pueden solaparse con modelos widget (`EducacionDistrict`, etc.) — ver widgets

## Conexiones externas

| **mali-whatsapp** | Estados de lead (fuente de verdad del catálogo operativo) |

## Variables de entorno

Sin env específicas (usa DB + CRM token vía otros módulos).

## Permisos

Módulo: `catalog_educacion`

## Relacionados

- [crm-educacion.md](./crm-educacion.md)
- [widgets.md](./widgets.md)
- [links.md](./links.md)
