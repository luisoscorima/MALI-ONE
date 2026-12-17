import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AppModule } from '@prisma/client';
import { RequireModule } from '../../core/guards/module.decorator';
import { CatalogEducacionService } from './catalog-educacion.service';
import { SigeOfertasService } from './sige-ofertas.service';
import { WhatsappCrmClientService } from '../crm/whatsapp-crm-client.service';
import {
  CreateEducacionLeadStatusDto,
  CrmDisponibleDto,
  UpdateEducacionLeadStatusDto,
  UpsertEducacionAreaDto,
  UpsertEducacionDistrictDto,
  UpsertEducacionOfertaDto,
  UpsertEducacionSedeDto,
} from './dto/catalog-educacion.dto';

@Controller('educacion-catalog')
@RequireModule(AppModule.catalog_educacion)
export class CatalogEducacionController {
  constructor(
    private readonly catalog: CatalogEducacionService,
    private readonly whatsappCrm: WhatsappCrmClientService,
    private readonly sigeOfertas: SigeOfertasService,
  ) {}

  @Patch('cursos/:id/crm')
  cursoCrm(@Param('id') id: string, @Body() body: CrmDisponibleDto) {
    return this.catalog.setCrmDisponible('curso', id, body.crmDisponible);
  }

  @Patch('programas/:id/crm')
  programaCrm(@Param('id') id: string, @Body() body: CrmDisponibleDto) {
    return this.catalog.setCrmDisponible('programa', id, body.crmDisponible);
  }

  /** Ofertas vigentes de Cursos de Arte copiadas de SIGE. */
  @Get('ofertas')
  ofertas(@Query('sedeId') sedeId?: string, @Query('periodo') periodo?: string) {
    return this.sigeOfertas.list({ sedeId: sedeId?.trim() || undefined, periodo: periodo?.trim() || undefined });
  }

  @Post('ofertas/sync')
  syncOfertas() {
    return this.sigeOfertas.sync();
  }

  @Get('options')
  options() {
    return this.catalog.options();
  }

  @Get('cursos')
  cursos() {
    return this.catalog.listCursos();
  }

  @Post('cursos')
  createCurso(@Body() body: UpsertEducacionOfertaDto) {
    return this.catalog.createCurso(body);
  }

  @Patch('cursos/:id')
  updateCurso(@Param('id') id: string, @Body() body: UpsertEducacionOfertaDto) {
    return this.catalog.updateCurso(id, body);
  }

  @Delete('cursos/:id')
  deleteCurso(@Param('id') id: string) {
    return this.catalog.deleteCurso(id);
  }

  @Get('programas')
  programas() {
    return this.catalog.listProgramas();
  }

  @Post('programas')
  createPrograma(@Body() body: UpsertEducacionOfertaDto) {
    return this.catalog.createPrograma(body);
  }

  @Patch('programas/:id')
  updatePrograma(
    @Param('id') id: string,
    @Body() body: UpsertEducacionOfertaDto,
  ) {
    return this.catalog.updatePrograma(id, body);
  }

  @Delete('programas/:id')
  deletePrograma(@Param('id') id: string) {
    return this.catalog.deletePrograma(id);
  }

  @Get('areas')
  areas() {
    return this.catalog.listAreas();
  }

  @Post('areas')
  createArea(@Body() body: UpsertEducacionAreaDto) {
    return this.catalog.createArea(body);
  }

  @Patch('areas/:id')
  updateArea(@Param('id') id: string, @Body() body: UpsertEducacionAreaDto) {
    return this.catalog.updateArea(id, body);
  }

  @Delete('areas/:id')
  deleteArea(@Param('id') id: string) {
    return this.catalog.deleteArea(id);
  }

  @Get('distritos')
  distritos() {
    return this.catalog.listDistritos();
  }

  @Post('distritos')
  createDistrito(@Body() body: UpsertEducacionDistrictDto) {
    return this.catalog.createDistrito(body);
  }

  @Patch('distritos/:id')
  updateDistrito(
    @Param('id') id: string,
    @Body() body: UpsertEducacionDistrictDto,
  ) {
    return this.catalog.updateDistrito(id, body);
  }

  @Delete('distritos/:id')
  deleteDistrito(@Param('id') id: string) {
    return this.catalog.deleteDistrito(id);
  }

  @Get('sedes')
  sedes() {
    return this.catalog.listSedes();
  }

  @Post('sedes')
  createSede(@Body() body: UpsertEducacionSedeDto) {
    return this.catalog.createSede(body);
  }

  @Patch('sedes/:id')
  updateSede(@Param('id') id: string, @Body() body: UpsertEducacionSedeDto) {
    return this.catalog.updateSede(id, body);
  }

  @Delete('sedes/:id')
  deleteSede(@Param('id') id: string) {
    return this.catalog.deleteSede(id);
  }

  @Get('estados-lead')
  estadosLead() {
    return this.whatsappCrm.fetchEducationStatuses();
  }

  @Post('estados-lead')
  createEstadoLead(@Body() body: CreateEducacionLeadStatusDto) {
    return this.whatsappCrm.createEducationStatus(body);
  }

  @Patch('estados-lead/:id')
  updateEstadoLead(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateEducacionLeadStatusDto,
  ) {
    return this.whatsappCrm.updateEducationStatus(id, body);
  }
}
