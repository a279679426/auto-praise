import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class PageDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 20;
}
export class FilteredPageDto extends PageDto {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(['active', 'disabled']) status?: 'active' | 'disabled';
}
export class StorePageDto extends FilteredPageDto {
  @IsOptional() @IsString() @MaxLength(64) merchantId?: string;
}
export class EntryPageDto extends FilteredPageDto {
  @IsOptional() @IsString() @MaxLength(64) storeId?: string;
}
export class ResourceIdDto {
  @IsString() @MaxLength(64) id!: string;
}
