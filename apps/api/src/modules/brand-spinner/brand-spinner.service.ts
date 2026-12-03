import { Injectable } from '@nestjs/common';
import type { BrandSpinnerConfigDto } from '@mali-one/shared';
import { BRAND_SPINNER_DEFAULTS } from '@mali-one/shared';
import { PrismaService } from '../../core/prisma/prisma.service';
import type { UpdateBrandSpinnerDto } from './dto/update-brand-spinner.dto';

@Injectable()
export class BrandSpinnerService {
  constructor(private readonly prisma: PrismaService) {}

  async getConfig(): Promise<BrandSpinnerConfigDto> {
    const row = await this.prisma.brandSpinnerSettings.upsert({
      where: { id: 'default' },
      create: { id: 'default' },
      update: {},
    });
    return this.toDto(row);
  }

  async updateConfig(dto: UpdateBrandSpinnerDto): Promise<BrandSpinnerConfigDto> {
    const row = await this.prisma.brandSpinnerSettings.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        size: dto.size,
        color: dto.color.toLowerCase(),
        speed: dto.speed,
        backdrop: dto.backdrop,
      },
      update: {
        size: dto.size,
        color: dto.color.toLowerCase(),
        speed: dto.speed,
        backdrop: dto.backdrop,
      },
    });
    return this.toDto(row);
  }

  private toDto(row: {
    size: number;
    color: string;
    speed: number;
    backdrop: string;
  }): BrandSpinnerConfigDto {
    const backdrop =
      row.backdrop === 'solid' ? 'solid' : BRAND_SPINNER_DEFAULTS.backdrop;
    return {
      size: row.size || BRAND_SPINNER_DEFAULTS.size,
      color: row.color || BRAND_SPINNER_DEFAULTS.color,
      speed: row.speed || BRAND_SPINNER_DEFAULTS.speed,
      backdrop,
    };
  }
}
