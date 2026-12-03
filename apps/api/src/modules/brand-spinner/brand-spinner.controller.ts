import { Body, Controller, Get, Put } from '@nestjs/common';
import { Public } from '../../core/guards/public.decorator';
import { SuperAdminOnly } from '../../core/guards/super-admin.decorator';
import { BrandSpinnerService } from './brand-spinner.service';
import { UpdateBrandSpinnerDto } from './dto/update-brand-spinner.dto';

@Controller('brand/spinner')
export class BrandSpinnerController {
  constructor(private readonly service: BrandSpinnerService) {}

  /** Público: kioskos y loaders de la app leen la misma config. */
  @Public()
  @Get()
  getConfig() {
    return this.service.getConfig();
  }

  @SuperAdminOnly()
  @Put()
  updateConfig(@Body() body: UpdateBrandSpinnerDto) {
    return this.service.updateConfig(body);
  }
}
