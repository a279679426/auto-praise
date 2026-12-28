import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class QrCreateDto {
  @IsUUID() requestId!: string;
  @IsString() @IsNotEmpty() @MaxLength(64) storeId!: string;
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;
}
export class QrStatusDto {
  @IsIn(['active', 'disabled']) status!: 'active' | 'disabled';
}
export class PublicEntryDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{12,64}$/) entryCode!: string;
}
