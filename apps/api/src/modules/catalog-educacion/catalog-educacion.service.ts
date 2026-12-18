import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import {
  UpsertEducacionAreaDto,
  UpsertEducacionDistrictDto,
  UpsertEducacionOfertaDto,
  UpsertEducacionSedeDto,
} from './dto/catalog-educacion.dto';

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = String(value ?? '').trim();
  return trimmed ? trimmed : null;
}

function slugify(value: string): string {
  const slug = value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'sede';
}

function money(value: Prisma.Decimal | null): number | null {
  return value == null ? null : Number(value);
}

const programaInclude = {
  cursos: {
    orderBy: { sortOrder: 'asc' as const },
    include: { curso: { select: { id: true, nombre: true } } },
  },
} satisfies Prisma.EducacionCatalogProgramaInclude;

@Injectable()
export class CatalogEducacionService {
  constructor(private readonly prisma: PrismaService) {}

  listAreas() {
    return this.prisma.educacionCatalogArea.findMany({
      orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
      include: { _count: { select: { children: true, cursos: true } } },
    }).then((rows) => rows.map((row) => this.areaDto(row)));
  }

  listCursos() {
    return this.prisma.educacionCatalogCurso.findMany({
      orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
      include: { area: { include: { parent: { select: { nombre: true } } } } },
    }).then((rows) => rows.map((row) => this.ofertaDto(row, row.area)));
  }

  listProgramas() {
    return this.prisma.educacionCatalogPrograma.findMany({
      orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
      include: programaInclude,
    }).then((rows) => rows.map((row) => this.programaDto(row)));
  }

  listSedes() {
    return this.prisma.educacionCatalogSede.findMany({
      orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
      include: { district: { select: { id: true, name: true } } },
    }).then((rows) => rows.map((row) => this.sedeDto(row)));
  }

  listDistritos() {
    return this.prisma.educacionDistrict.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: { select: { catalogSedes: true } },
      },
    }).then((rows) => rows.map((row) => this.districtDto(row)));
  }

  async options() {
    const [cursos, programas, sedes] = await Promise.all([
      this.prisma.educacionCatalogCurso.findMany({
        where: { activo: true },
        orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
        select: { id: true, nombre: true, horario: true },
      }),
      this.prisma.educacionCatalogPrograma.findMany({
        where: { activo: true },
        orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
        select: { id: true, nombre: true },
      }),
      this.prisma.educacionCatalogSede.findMany({
        where: { activo: true },
        orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
        select: { id: true, nombre: true, slug: true },
      }),
    ]);
    return { cursos, programas, sedes };
  }

  /**
   * Lo vendible en el CRM. `cursos` incluye los de SIGE aunque estén inactivos en la web (Caja debe poder elegirlos).
   * `ep`: programas y cursos de Extensión Profesional; `crm` dice si el asesor puede ofrecerlo (interruptor) y
   * `grupos` dónde se busca: un curso de un programa sale en su línea y también en el programa.
   */
  async saleOptions() {
    const [base, cursos, programas, cursosEp] = await Promise.all([
      this.options(),
      this.prisma.educacionCatalogCurso.findMany({
        where: { OR: [{ activo: true }, { sigeCursoId: { not: null } }], NOT: { area: { codigo: { in: ['DCC', 'ACL'] } } } },
        orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }], select: { id: true, nombre: true, horario: true },
      }),
      this.prisma.educacionCatalogPrograma.findMany({
        where: { OR: [{ activo: true }, { crmDisponible: true }] },
        orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }], select: { id: true, nombre: true, crmDisponible: true },
      }),
      this.prisma.educacionCatalogCurso.findMany({
        where: { OR: [{ activo: true }, { crmDisponible: true }], area: { codigo: { in: ['DCC', 'ACL'] } } },
        orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }], select: {
          id: true, nombre: true, crmDisponible: true, area: { select: { codigo: true, nombre: true } },
          programas: { select: { programa: { select: { nombre: true } } } },
        },
      }),
    ]);
    return {
      ...base,
      cursos,
      ep: [
        ...programas.map(row => ({
          ref: `programa:${row.id}`, nombre: 'Programa completo', crm: row.crmDisponible, linea: 'ACP', grupos: [row.nombre],
        })),
        ...cursosEp.map(row => ({
          ref: `curso:${row.id}`, nombre: row.nombre, crm: row.crmDisponible, linea: row.area?.codigo ?? null,
          grupos: [row.area?.codigo === 'ACL' ? 'Cursos Libres' : row.area?.nombre ?? 'Otros', ...row.programas.map(link => link.programa.nombre)],
        })),
      ],
    };
  }

  async createCurso(dto: UpsertEducacionOfertaDto) {
    const areaId = await this.resolveAreaId(dto.areaId);
    const row = await this.prisma.educacionCatalogCurso.create({
      data: { ...this.ofertaData(dto), areaId },
      include: { area: { include: { parent: { select: { nombre: true } } } } },
    });
    return this.ofertaDto(row, row.area);
  }

  async updateCurso(id: string, dto: UpsertEducacionOfertaDto) {
    await this.ensureCurso(id);
    const areaId = dto.areaId === undefined ? undefined : await this.resolveAreaId(dto.areaId);
    const row = await this.prisma.educacionCatalogCurso.update({
      where: { id },
      data: { ...this.ofertaData(dto), ...(areaId !== undefined ? { areaId } : {}) },
      include: { area: { include: { parent: { select: { nombre: true } } } } },
    });
    return this.ofertaDto(row, row.area);
  }

  async deleteCurso(id: string) {
    await this.ensureCurso(id);
    await this.prisma.educacionCatalogCurso.delete({ where: { id } });
    return { ok: true };
  }

  async createPrograma(dto: UpsertEducacionOfertaDto) {
    const cursoIds = await this.cursoIdsOrThrow(dto.cursoIds ?? []);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.educacionCatalogPrograma.create({
        data: this.ofertaData(dto),
      });
      await this.writeProgramaCursos(tx, created.id, cursoIds);
      return tx.educacionCatalogPrograma.findUniqueOrThrow({
        where: { id: created.id },
        include: programaInclude,
      });
    });
    return this.programaDto(row);
  }

  async updatePrograma(id: string, dto: UpsertEducacionOfertaDto) {
    await this.ensurePrograma(id);
    const cursoIds = dto.cursoIds === undefined ? undefined : await this.cursoIdsOrThrow(dto.cursoIds);
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.educacionCatalogPrograma.update({
        where: { id },
        data: this.ofertaData(dto),
      });
      if (cursoIds !== undefined) await this.writeProgramaCursos(tx, id, cursoIds);
      return tx.educacionCatalogPrograma.findUniqueOrThrow({
        where: { id },
        include: programaInclude,
      });
    });
    return this.programaDto(row);
  }

  async deletePrograma(id: string) {
    await this.ensurePrograma(id);
    await this.prisma.educacionCatalogPrograma.delete({ where: { id } });
    return { ok: true };
  }

  async createSede(dto: UpsertEducacionSedeDto) {
    const districtId = await this.resolveDistrictId(dto.districtId);
    const row = await this.prisma.educacionCatalogSede.create({
      data: {
        ...this.sedeCreateFields(dto),
        districtId,
        slug: await this.uniqueSlug(dto.nombre),
      },
      include: { district: { select: { id: true, name: true } } },
    });
    return this.sedeDto(row);
  }

  async updateSede(id: string, dto: UpsertEducacionSedeDto) {
    await this.ensureSede(id);
    const data = this.sedeUpdateFields(dto);
    if (dto.districtId !== undefined) {
      data.districtId = await this.resolveDistrictId(dto.districtId);
    }
    const row = await this.prisma.educacionCatalogSede.update({
      where: { id },
      data,
      include: { district: { select: { id: true, name: true } } },
    });
    return this.sedeDto(row);
  }

  async deleteSede(id: string) {
    await this.ensureSede(id);
    await this.prisma.educacionCatalogSede.delete({ where: { id } });
    return { ok: true };
  }

  async createDistrito(dto: UpsertEducacionDistrictDto) {
    const nombre = dto.nombre.trim();
    const max = await this.prisma.educacionDistrict.aggregate({ _max: { sortOrder: true } });
    const row = await this.prisma.educacionDistrict.create({
      data: {
        name: nombre,
        slug: await this.uniqueDistrictSlug(nombre),
        brochureUrl: emptyToNull(dto.brochureUrl),
        sortOrder: dto.sortOrder ?? (max._max.sortOrder ?? -1) + 1,
      },
      include: { _count: { select: { catalogSedes: true } } },
    });
    return this.districtDto(row);
  }

  async updateDistrito(id: string, dto: UpsertEducacionDistrictDto) {
    await this.ensureDistrito(id);
    const row = await this.prisma.educacionDistrict.update({
      where: { id },
      data: {
        name: dto.nombre.trim(),
        brochureUrl: emptyToNull(dto.brochureUrl),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
      include: { _count: { select: { catalogSedes: true } } },
    });
    return this.districtDto(row);
  }

  async createArea(dto: UpsertEducacionAreaDto) {
    const parentId = await this.assertAreaParent(null, emptyToNull(dto.parentId));
    const nombre = dto.nombre.trim();
    const row = await this.prisma.educacionCatalogArea.create({
      data: {
        nombre,
        slug: await this.uniqueAreaSlug(nombre),
        parentId,
        whatsappArea: parentId ? null : emptyToNull(dto.whatsappArea),
        activo: dto.activo ?? true,
        sortOrder: dto.sortOrder ?? await this.nextAreaSort(parentId),
      },
      include: { _count: { select: { children: true, cursos: true } } },
    });
    return this.areaDto(row);
  }

  async updateArea(id: string, dto: UpsertEducacionAreaDto) {
    await this.ensureArea(id);
    const parentId = await this.assertAreaParent(id, emptyToNull(dto.parentId));
    const row = await this.prisma.educacionCatalogArea.update({
      where: { id },
      data: {
        nombre: dto.nombre.trim(),
        parentId,
        whatsappArea: parentId ? null : emptyToNull(dto.whatsappArea),
        activo: dto.activo ?? true,
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
      include: { _count: { select: { children: true, cursos: true } } },
    });
    return this.areaDto(row);
  }

  async deleteArea(id: string) {
    const row = await this.prisma.educacionCatalogArea.findUnique({
      where: { id },
      include: { _count: { select: { children: true, cursos: true } } },
    });
    if (!row) throw new NotFoundException('Área no encontrada');
    const label = row.parentId ? 'línea' : 'área';
    if (row._count.children > 0) {
      throw new BadRequestException('Esta área tiene líneas. Elimínalas antes.');
    }
    if (row._count.cursos > 0) {
      throw new BadRequestException(`Esta ${label} tiene cursos. Cámbialos de área antes de eliminarla.`);
    }
    await this.prisma.educacionCatalogArea.delete({ where: { id } });
    return { ok: true };
  }

  async deleteDistrito(id: string) {
    const row = await this.prisma.educacionDistrict.findUnique({
      where: { id },
      include: { _count: { select: { catalogSedes: true } } },
    });
    if (!row) throw new NotFoundException('Distrito no encontrado');
    if (row._count.catalogSedes > 0) {
      throw new BadRequestException('Este distrito todavía tiene sedes. Cámbialas de distrito antes de eliminarlo.');
    }
    await this.prisma.educacionDistrict.delete({ where: { id } });
    return { ok: true };
  }

  /** Interruptor «Disponible en CRM» de un curso o programa (no toca el resto de la ficha). */
  async setCrmDisponible(kind: 'curso' | 'programa', id: string, crmDisponible: boolean) {
    if (kind === 'curso') {
      await this.ensureCurso(id);
      await this.prisma.educacionCatalogCurso.update({ where: { id }, data: { crmDisponible } });
    } else {
      await this.ensurePrograma(id);
      await this.prisma.educacionCatalogPrograma.update({ where: { id }, data: { crmDisponible } });
    }
    return { id, crmDisponible };
  }

  private ofertaData(dto: UpsertEducacionOfertaDto) {
    return {
      nombre: dto.nombre.trim(),
      precio: dto.precio == null ? null : new Prisma.Decimal(dto.precio),
      descuento: emptyToNull(dto.descuento),
      horario: emptyToNull(dto.horario),
      activo: dto.activo ?? true,
      sortOrder: dto.sortOrder ?? 0,
    };
  }

  private sedeCreateFields(dto: UpsertEducacionSedeDto) {
    return {
      nombre: dto.nombre.trim(),
      direccion: emptyToNull(dto.direccion),
      whatsapp: emptyToNull(dto.whatsapp),
      correo: emptyToNull(dto.correo),
      brochureUrl: emptyToNull(dto.brochureUrl),
      icon: emptyToNull(dto.icon) || 'location_on',
      horarioHtml: emptyToNull(dto.horarioHtml),
      lat: dto.lat ?? null,
      lng: dto.lng ?? null,
      showOnSelector: dto.showOnSelector ?? true,
      showOnMap: dto.showOnMap ?? false,
      activo: dto.activo ?? true,
      sortOrder: dto.sortOrder ?? 0,
    };
  }

  private sedeUpdateFields(dto: UpsertEducacionSedeDto) {
    const data: {
      nombre?: string;
      direccion?: string | null;
      whatsapp?: string | null;
      correo?: string | null;
      brochureUrl?: string | null;
      icon?: string;
      horarioHtml?: string | null;
      lat?: number | null;
      lng?: number | null;
      showOnSelector?: boolean;
      showOnMap?: boolean;
      activo?: boolean;
      sortOrder?: number;
      districtId?: string | null;
    } = {};
    if (dto.nombre !== undefined) data.nombre = dto.nombre.trim();
    if (dto.direccion !== undefined) data.direccion = emptyToNull(dto.direccion);
    if (dto.whatsapp !== undefined) data.whatsapp = emptyToNull(dto.whatsapp);
    if (dto.correo !== undefined) data.correo = emptyToNull(dto.correo);
    if (dto.brochureUrl !== undefined) data.brochureUrl = emptyToNull(dto.brochureUrl);
    if (dto.icon !== undefined) data.icon = emptyToNull(dto.icon) || 'location_on';
    if (dto.horarioHtml !== undefined) data.horarioHtml = emptyToNull(dto.horarioHtml);
    if (dto.lat !== undefined) data.lat = dto.lat;
    if (dto.lng !== undefined) data.lng = dto.lng;
    if (dto.showOnSelector !== undefined) data.showOnSelector = dto.showOnSelector;
    if (dto.showOnMap !== undefined) data.showOnMap = dto.showOnMap;
    if (dto.activo !== undefined) data.activo = dto.activo;
    if (dto.sortOrder !== undefined) data.sortOrder = dto.sortOrder;
    return data;
  }

  private async uniqueSlug(nombre: string) {
    const base = slugify(nombre);
    let slug = base;
    let n = 2;
    while (
      await this.prisma.educacionCatalogSede.findFirst({
        where: { slug },
        select: { id: true },
      })
    ) {
      slug = `${base}-${n}`;
      n += 1;
    }
    return slug;
  }

  private ofertaDto(
    row: {
      id: string;
      nombre: string;
      codigo: string | null;
      crmDisponible: boolean;
      precio: Prisma.Decimal | null;
      descuento: string | null;
      horario: string | null;
      activo: boolean;
      sortOrder: number;
    },
    area?: { id: string; nombre: string; parent: { nombre: string } | null } | null,
  ) {
    return {
      id: row.id,
      nombre: row.nombre,
      codigo: row.codigo,
      crmDisponible: row.crmDisponible,
      precio: money(row.precio),
      descuento: row.descuento,
      horario: row.horario,
      activo: row.activo,
      sortOrder: row.sortOrder,
      areaId: area?.id ?? null,
      area: area
        ? {
            id: area.id,
            nombre: area.nombre,
            parentNombre: area.parent?.nombre ?? null,
          }
        : null,
    };
  }

  private programaDto(row: {
    id: string;
    nombre: string;
    codigo: string | null;
    crmDisponible: boolean;
    precio: Prisma.Decimal | null;
    descuento: string | null;
    horario: string | null;
    activo: boolean;
    sortOrder: number;
    cursos: { curso: { id: string; nombre: string } }[];
  }) {
    return {
      ...this.ofertaDto(row),
      cursos: row.cursos.map((item) => item.curso),
    };
  }

  private areaDto(row: {
    id: string;
    slug: string;
    nombre: string;
    parentId: string | null;
    whatsappArea: string | null;
    activo: boolean;
    sortOrder: number;
    _count: { children: number; cursos: number };
  }) {
    return {
      id: row.id,
      slug: row.slug,
      nombre: row.nombre,
      parentId: row.parentId,
      whatsappArea: row.whatsappArea,
      activo: row.activo,
      sortOrder: row.sortOrder,
      lineas: row._count.children,
      cursos: row._count.cursos,
    };
  }

  private sedeDto(row: {
    id: string;
    slug: string;
    nombre: string;
    direccion: string | null;
    whatsapp: string | null;
    correo: string | null;
    brochureUrl: string | null;
    icon: string;
    horarioHtml: string | null;
    lat: number | null;
    lng: number | null;
    districtId?: string | null;
    showOnSelector: boolean;
    showOnMap: boolean;
    activo: boolean;
    sortOrder: number;
    district?: { id: string; name: string } | null;
  }) {
    return {
      id: row.id,
      slug: row.slug,
      nombre: row.nombre,
      direccion: row.direccion,
      whatsapp: row.whatsapp,
      correo: row.correo,
      brochureUrl: row.brochureUrl,
      icon: row.icon,
      horarioHtml: row.horarioHtml,
      lat: row.lat,
      lng: row.lng,
      districtId: row.district?.id ?? row.districtId ?? null,
      distrito: row.district ? { id: row.district.id, nombre: row.district.name } : null,
      showOnSelector: row.showOnSelector,
      showOnMap: row.showOnMap,
      activo: row.activo,
      sortOrder: row.sortOrder,
    };
  }

  private districtDto(row: {
    id: string;
    name: string;
    slug: string;
    brochureUrl: string | null;
    sortOrder: number;
    _count: { catalogSedes: number };
  }) {
    return {
      id: row.id,
      nombre: row.name,
      slug: row.slug,
      brochureUrl: row.brochureUrl,
      sortOrder: row.sortOrder,
      sedes: row._count.catalogSedes,
    };
  }

  private async cursoIdsOrThrow(ids: string[]) {
    const unique: string[] = [];
    for (const id of ids) {
      const trimmed = id.trim();
      if (trimmed && !unique.includes(trimmed)) unique.push(trimmed);
    }
    if (unique.length === 0) return unique;
    const found = await this.prisma.educacionCatalogCurso.findMany({
      where: { id: { in: unique } },
      select: { id: true },
    });
    if (found.length !== unique.length) {
      throw new BadRequestException('Alguno de los cursos no está en el catálogo');
    }
    return unique;
  }

  private async writeProgramaCursos(
    tx: Prisma.TransactionClient,
    programaId: string,
    cursoIds: string[],
  ) {
    await tx.educacionCatalogProgramaCurso.deleteMany({ where: { programaId } });
    if (cursoIds.length === 0) return;
    await tx.educacionCatalogProgramaCurso.createMany({
      data: cursoIds.map((cursoId, sortOrder) => ({ programaId, cursoId, sortOrder })),
    });
  }

  private async resolveAreaId(value: string | null | undefined) {
    const id = emptyToNull(value);
    if (!id) return null;
    const row = await this.prisma.educacionCatalogArea.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('El área no está en el catálogo');
    return id;
  }

  private async assertAreaParent(id: string | null, parentId: string | null) {
    if (!parentId) return null;
    if (id && parentId === id) {
      throw new BadRequestException('Un área no puede ser su propia línea.');
    }
    const parent = await this.prisma.educacionCatalogArea.findUnique({
      where: { id: parentId },
      select: { id: true, parentId: true },
    });
    if (!parent) throw new BadRequestException('El área padre no está en el catálogo');
    if (parent.parentId) {
      throw new BadRequestException('Una línea no puede contener otra línea.');
    }
    if (id) {
      const children = await this.prisma.educacionCatalogArea.count({ where: { parentId: id } });
      if (children > 0) {
        throw new BadRequestException('Esta área tiene líneas y no puede pasar a ser una línea.');
      }
    }
    return parentId;
  }

  private async nextAreaSort(parentId: string | null) {
    const max = await this.prisma.educacionCatalogArea.aggregate({
      where: { parentId },
      _max: { sortOrder: true },
    });
    return (max._max.sortOrder ?? -1) + 1;
  }

  private async uniqueAreaSlug(nombre: string) {
    const raw = slugify(nombre);
    const base = raw === 'sede' ? 'area' : raw;
    let slug = base;
    let n = 2;
    while (
      await this.prisma.educacionCatalogArea.findFirst({
        where: { slug },
        select: { id: true },
      })
    ) {
      slug = `${base}-${n}`;
      n += 1;
    }
    return slug;
  }

  private async ensureArea(id: string) {
    const row = await this.prisma.educacionCatalogArea.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Área no encontrada');
  }

  private async resolveDistrictId(value: string | null | undefined) {
    const id = emptyToNull(value);
    if (!id) return null;
    const row = await this.prisma.educacionDistrict.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('El distrito no está en el catálogo');
    return id;
  }

  private async uniqueDistrictSlug(nombre: string) {
    const base = slugify(nombre);
    let slug = base;
    let n = 2;
    while (
      await this.prisma.educacionDistrict.findFirst({
        where: { slug },
        select: { id: true },
      })
    ) {
      slug = `${base}-${n}`;
      n += 1;
    }
    return slug;
  }

  private async ensureDistrito(id: string) {
    const row = await this.prisma.educacionDistrict.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Distrito no encontrado');
  }

  private async ensureCurso(id: string) {
    const row = await this.prisma.educacionCatalogCurso.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Curso no encontrado');
  }

  private async ensurePrograma(id: string) {
    const row = await this.prisma.educacionCatalogPrograma.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Programa no encontrado');
  }

  private async ensureSede(id: string) {
    const row = await this.prisma.educacionCatalogSede.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Sede no encontrada');
  }
}
