import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Post, Put, Req, Res, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { bcpLocal } from './bcp-local';
import { BcpSyncService } from './bcp-sync.service';
import { AppModule, User } from '@prisma/client';
import { RequireModule } from '../../core/guards/module.decorator';
import { TreasurySourceInputDto, TreasuryTargetInputDto, TreasuryPaymentQueryDto, MercadoPagoPaymentQueryDto } from './dto/treasury.dto';
import { TreasuryPaymentsService } from './treasury-payments.service';
import { TreasuryService } from './treasury.service';
import { NiubizSyncService } from './niubiz-sync.service';
import { Roles } from '../../core/guards/roles.decorator';
import { MercadoPagoSyncService } from './mercadopago-sync.service';
import { NiubizPayCashService } from './niubiz-paycash.service';

function sendXlsx(res: Response, file: { buffer: Buffer; filename: string }) {
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  return res.send(file.buffer);
}

@Controller('treasury')
@RequireModule(AppModule.treasury)
export class TreasuryController {
  private readonly serverBcp = process.env.NODE_ENV === 'production' || !!process.env.BCP_LOGIN_SCRIPT;
  constructor(
    private readonly bcp: BcpSyncService,
    private readonly treasury: TreasuryService,
    private readonly payments: TreasuryPaymentsService,
    private readonly niubiz: NiubizSyncService,
    private readonly mercadoPago: MercadoPagoSyncService,
    private readonly niubizPayCash: NiubizPayCashService,
  ) {}

  @Roles('admin')
  @Post('bcp/sync')
  async startBcp(@Req() req: Parameters<typeof bcpLocal>[0], @Body('sourceId') id: string) {
    if (this.serverBcp) return this.bcp.start(id, req.user.id);
    bcpLocal(req, 'status');
    const source = (await this.treasury.overview()).sources.find(s => s.id === id && s.provider === 'bcp' && s.active);
    if (!source) throw new BadRequestException('Selecciona una fuente BCP activa.');
    return bcpLocal(req, 'start', source.vaultItemId);
  }

  @Roles('admin')
  @Get('bcp/status')
  statusBcp(@Req() req: Parameters<typeof bcpLocal>[0], @Query('sourceId') id: string) {
    return this.serverBcp ? this.bcp.status(id) : bcpLocal(req, 'status');
  }

  @Roles('admin')
  @Get('bcp/rows')
  async rowsBcp(@Req() req: Parameters<typeof bcpLocal>[0], @Res() res: Response,
    @Query('sourceId') id: string, @Query('cursor') cursor?: string) {
    return res.set('Cache-Control', 'no-store').json(this.serverBcp ? await this.bcp.rows(id, cursor) : bcpLocal(req, 'rows'));
  }

  @Get('niubiz/paycash/status')
  niubizPayCashStatus() { return this.niubizPayCash.status(); }

  @Post('niubiz/paycash/sync')
  @Roles('admin')
  syncNiubizPayCash(@Req() req: { user: User }) { return this.niubizPayCash.start(req.user); }

  @Get('niubiz/paycash/payments')
  niubizPayCashPayments(@Query() query: TreasuryPaymentQueryDto) { return this.niubizPayCash.list(query); }

  @Get('niubiz/paycash/payments/export')
  async exportNiubizPayCash(@Query() query: TreasuryPaymentQueryDto, @Res() res: Response) {
    return sendXlsx(res, await this.niubizPayCash.exportXlsx(query));
  }

  @Get('mercadopago/:sourceId/status')
  mercadoPagoStatus(@Param('sourceId') sourceId: string) { return this.mercadoPago.status(sourceId); }

  @Post('mercadopago/:sourceId/sync')
  @Roles('admin')
  syncMercadoPago(@Req() req: { user: User }, @Param('sourceId') sourceId: string, @Body() body: MercadoPagoPaymentQueryDto) {
    return this.mercadoPago.start(sourceId, { from: body.from, to: body.to }, req.user);
  }

  @Get('mercadopago/:sourceId/payments')
  mercadoPagoPayments(@Param('sourceId') sourceId: string, @Query() query: MercadoPagoPaymentQueryDto) {
    return this.mercadoPago.list(sourceId, query);
  }

  @Get('mercadopago/:sourceId/payments/export')
  async exportMercadoPago(
    @Param('sourceId') sourceId: string,
    @Query() query: MercadoPagoPaymentQueryDto,
    @Res() res: Response,
  ) {
    return sendXlsx(res, await this.mercadoPago.exportXlsx(sourceId, query));
  }

  @Get('niubiz/status')
  niubizStatus() { return this.niubiz.status(); }

  @Post('niubiz/sync')
  @Roles('admin')
  syncNiubiz(@Req() req: { user: User }, @Body() body: TreasuryPaymentQueryDto) {
    return this.niubiz.start({ from: body.from, to: body.to }, req.user);
  }

  @Get('payments')
  listPayments(@Query() query: TreasuryPaymentQueryDto) { return this.payments.list(query); }

  @Get('payments/export')
  async exportPayments(@Query() query: TreasuryPaymentQueryDto, @Res() res: Response) {
    return sendXlsx(res, await this.payments.exportXlsx(query));
  }

  @Post('payments/import-niubiz')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  importNiubiz(@Req() req: { user: User }, @UploadedFile() file?: Express.Multer.File) {
    if (!file?.buffer || !file.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException('Selecciona el exportado XLSX de Niubiz.');
    return this.payments.importXlsx(req.user, file.buffer);
  }

  @Get()
  overview() {
    return this.treasury.overview();
  }

  @Post('sources')
  createSource(@Req() req: { user: User }, @Body() body: TreasurySourceInputDto) {
    if (body.provider === 'bcp' && req.user.role !== 'admin') throw new ForbiddenException();
    return this.treasury.saveSource(req.user, body);
  }

  @Put('sources/:id')
  updateSource(@Req() req: { user: User }, @Param('id') id: string, @Body() body: TreasurySourceInputDto) {
    if (body.provider === 'bcp' && req.user.role !== 'admin') throw new ForbiddenException();
    return this.treasury.saveSource(req.user, body, id);
  }

  @Post('sources/:sourceId/targets')
  createTarget(@Req() req: { user: User }, @Param('sourceId') sourceId: string, @Body() body: TreasuryTargetInputDto) {
    return this.treasury.saveTarget(req.user, sourceId, body);
  }

  @Put('sources/:sourceId/targets/:id')
  updateTarget(
    @Req() req: { user: User }, @Param('sourceId') sourceId: string,
    @Param('id') id: string, @Body() body: TreasuryTargetInputDto,
  ) {
    return this.treasury.saveTarget(req.user, sourceId, body, id);
  }
}
