# Changelog — catalog-educacion

Formato: entradas en orden inverso (lo más reciente arriba). Cada mejora del módulo debe registrarse aquí.

## [Unreleased]

- Cursos: buscador por nombre o código y filtros por línea o programa, disponibilidad en el CRM y estado. Cada curso dice de qué programa es parte.
- Migración `20261218170000`: enlaza los 13 cursos del Programa de Gestión Cultural (PEGC) según el Excel de códigos. No enciende ni apaga cursos.
- «Programa completo» y cursos de Extensión Profesional salen agrupados para el CRM (`saleOptions().ep[].grupos`).
- La copia de SIGE no ofrece horarios que ya terminaron, aunque SIGE no conecte.
- Sedes: campos `whatsapp` (número) y `correo` propios. En el mapa de sedes reemplazan al WhatsApp y al correo generales; vacíos, se usan los generales. La línea "Llamadas" sigue siendo general.

## [2026-11-05] — baseline documental

Reorganización de la documentación por módulo. Contenido consolidado desde el código y la documentación previa del módulo.

- Catálogo cursos/programas/sedes + estados lead.
