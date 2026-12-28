import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class MerchantCreateDto {
  @IsUUID() requestId!: string;
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;
}
export class StoreCreateDto extends MerchantCreateDto {
  @IsOptional() @IsString() @MaxLength(64) merchantId?: string;
}

export class StoreUpdateDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  meituanReviewUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  dianpingReviewUrl?: string | null;

  @IsOptional()
  @IsIn(['meituan', 'dianping', null])
  defaultPlatform?: 'meituan' | 'dianping' | null;
}

export class ReviewLinkDecisionDto {
  @IsUUID() requestId!: string;
  @IsIn(['approved', 'rejected']) decision!: 'approved' | 'rejected';
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
