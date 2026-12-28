import {
  IsString,
  Length,
  MaxLength,
  Matches,
  IsOptional,
} from 'class-validator';

export class LoginDto {
  @IsString() @Length(3, 64) username!: string;
  @IsString() @Length(1, 72) password!: string;
}
export class RefreshDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Matches(/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/)
  refreshToken?: string;
}
