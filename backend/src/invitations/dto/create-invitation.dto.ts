import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { IsEmail, IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreateInvitationDto {
  @ApiProperty({ example: 'new.hire@taskflow.dev' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional({
    enum: Role,
    default: Role.EMPLOYEE,
    description: 'Managers may only invite employees.',
  })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @ApiPropertyOptional({
    description:
      'Department to place the invitee in. Managers can only use departments they manage.',
  })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({
    example: 'Frontend Developer',
    description: 'Job title / specialty copied to the user when they accept.',
  })
  @IsOptional()
  @IsString()
  jobTitle?: string;
}
