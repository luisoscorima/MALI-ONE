import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsString, Matches, Max, Min } from 'class-validator';

export class UpdateBrandSpinnerDto {
  @Type(() => Number)
  @IsNumber()
  @Min(24)
  @Max(160)
  size!: number;

  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/, {
    message: 'color debe ser un hexadecimal #RRGGBB',
  })
  color!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.4)
  @Max(3)
  speed!: number;

  @IsIn(['aurora', 'solid'])
  backdrop!: 'aurora' | 'solid';
}
