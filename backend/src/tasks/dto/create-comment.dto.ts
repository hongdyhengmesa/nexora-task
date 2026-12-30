import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateCommentDto {
  @ApiPropertyOptional({ description: 'Comma-separated task participant IDs' })
  @IsOptional()
  @IsString()
  @MaxLength(369)
  mentionIds?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  helperId?: string;

  @ApiPropertyOptional({ example: 'Blocked on the design review.' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  body?: string;

  @ApiPropertyOptional({ description: 'Message in this task being replied to' })
  @IsOptional()
  @IsUUID()
  replyToId?: string;
}


export class ReactionDto {
  @IsIn(['👍', '❤️', '😂', '😮', '🎉', '🙏', ''])
  emoji!: string;
}

export class TypingDto {
  @IsIn(['start', 'stop'])
  state!: 'start' | 'stop';
}
