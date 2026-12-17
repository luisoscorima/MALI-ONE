import { Module } from '@nestjs/common';
import { CatalogEducacionController } from './catalog-educacion.controller';
import { CatalogEducacionService } from './catalog-educacion.service';
import { SigeOfertasService } from './sige-ofertas.service';

@Module({
  controllers: [CatalogEducacionController],
  providers: [CatalogEducacionService, SigeOfertasService],
  exports: [CatalogEducacionService, SigeOfertasService],
})
export class CatalogEducacionModule {}
