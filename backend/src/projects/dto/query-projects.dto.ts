import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';

export class QueryProjectsDto {
  @ApiPropertyOptional({ enum: ['brief'] })
  @IsOptional()
  @IsIn(['brief'])
  view?: 'brief';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ description: 'Search project name and description' })
  @IsOptional()
  @IsString()
  search?: string;
}
