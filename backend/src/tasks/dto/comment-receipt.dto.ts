import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsIn, IsUUID } from 'class-validator';

export class CommentReceiptDto {
  @ApiProperty({ type: [String], maxItems: 100 })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  commentIds!: string[];

  @ApiProperty({ enum: ['delivered', 'seen'] })
  @IsIn(['delivered', 'seen'])
  status!: 'delivered' | 'seen';
}
