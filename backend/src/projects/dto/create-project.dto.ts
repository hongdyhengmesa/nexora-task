import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';

export class CreateProjectDto {
  @ApiProperty({ example: 'Website redesign' })
  @IsString()
  @MinLength(2)
  name: string;

  @ApiPropertyOptional({
    example: 'Refresh the marketing site and improve conversion.',
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ description: 'Department that owns the project' })
  @IsUUID()
  departmentId: string;

  @ApiPropertyOptional({ description: 'User id of the project lead' })
  @IsOptional()
  @IsUUID()
  managerId?: string | null;

  @ApiPropertyOptional({ example: '2026-01-05T09:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  startDate?: string | null;

  @ApiPropertyOptional({ example: '2026-03-01T17:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  dueDate?: string | null;
}
