import { Module } from '@nestjs/common';
import { BrandSpinnerController } from './brand-spinner.controller';
import { BrandSpinnerService } from './brand-spinner.service';

@Module({
  controllers: [BrandSpinnerController],
  providers: [BrandSpinnerService],
  exports: [BrandSpinnerService],
})
export class BrandSpinnerModule {}
