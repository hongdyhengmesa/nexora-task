import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ForgotPasswordDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export class ResetPasswordDto extends ForgotPasswordDto {
  @ApiProperty({ description: 'Six-digit email code, including any leading zeros' })
  @IsString()
  @Matches(/^[0-9]{6}$/, { message: 'Enter the six-digit code' })
  code: string;

  @ApiProperty({ minLength: 8, writeOnly: true })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  newPassword: string;
}
