import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class GrantEditDto {
  @ApiProperty({ description: 'Employee user id who may edit this task' })
  @IsUUID()
  userId: string;
}
