import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Min,
  MinLength,
} from 'class-validator';
import {
  ScreenCastControlProtocol,
  ScreenCastMediaType,
  ScreenCastOrientation,
} from '@prisma/client';

export class CreateScreenCastPlaylistDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @IsOptional()
  @IsBoolean()
  crossfade?: boolean;

  @IsOptional()
  @IsBoolean()
  kenBurns?: boolean;
}

export class UpdateScreenCastPlaylistDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @IsOptional()
  @IsBoolean()
  crossfade?: boolean;

  @IsOptional()
  @IsBoolean()
  kenBurns?: boolean;
}

export class CreateScreenCastPlaylistItemDto {
  @IsString()
  @MinLength(1)
  mediaUrl!: string;

  @IsEnum(ScreenCastMediaType)
  mediaType!: ScreenCastMediaType;

  @IsOptional()
  @IsInt()
  @Min(1000)
  durationMs?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class UpdateScreenCastPlaylistItemDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  mediaUrl?: string;

  @IsOptional()
  @IsEnum(ScreenCastMediaType)
  mediaType?: ScreenCastMediaType;

  @IsOptional()
  @IsInt()
  @Min(1000)
  durationMs?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class CreateScreenCastMonitorDto {
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9_-]{1,62}$/, {
    message:
      'screenKey debe ser minúsculas, números, guiones o guion bajo (2–63 chars)',
  })
  screenKey!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsEnum(ScreenCastOrientation)
  orientation?: ScreenCastOrientation;

  @IsOptional()
  @IsString()
  playlistId?: string | null;

  @IsOptional()
  @IsString()
  photoUrl?: string | null;
}

export class UpdateScreenCastMonitorDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9_-]{1,62}$/, {
    message:
      'screenKey debe ser minúsculas, números, guiones o guion bajo (2–63 chars)',
  })
  screenKey?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  location?: string | null;

  @IsOptional()
  @IsEnum(ScreenCastOrientation)
  orientation?: ScreenCastOrientation;

  @IsOptional()
  @IsString()
  playlistId?: string | null;

  @IsOptional()
  @IsString()
  photoUrl?: string | null;
}

export class CreateScreenCastScheduleOverrideDto {
  @IsString()
  @MinLength(1)
  monitorId!: string;

  @IsString()
  @MinLength(1)
  playlistId!: string;

  @IsString()
  startsAt!: string;

  @IsString()
  endsAt!: string;
}

export class UpdateScreenCastScheduleOverrideDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  monitorId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  playlistId?: string;

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;
}

export class ScreenCastBlackoutDto {
  @IsBoolean()
  enabled!: boolean;
}

export class ScreenCastReloadDto {
  @IsOptional()
  @IsBoolean()
  hard?: boolean;
}

export class ScreenCastPowerDto {
  @IsIn(['ON', 'OFF'])
  action!: 'ON' | 'OFF';
}

export class CreateScreenCastBridgeDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(1)
  siteKey!: string;
}

export class UpdateScreenCastMonitorControlDto {
  @IsOptional()
  @IsEnum(ScreenCastControlProtocol)
  controlProtocol?: ScreenCastControlProtocol;

  @IsOptional()
  @IsString()
  bridgeId?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/, {
    message: 'macAddress inválida',
  })
  macAddress?: string | null;

  @IsOptional()
  @IsString()
  lanIp?: string | null;
}
