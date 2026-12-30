import { CommentReceiptDto } from './dto/comment-receipt.dto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { TasksService } from './tasks.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { QueryTasksDto } from './dto/query-tasks.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { AssignTaskDto } from './dto/assign-task.dto';
import { CreateCommentDto, ReactionDto, TypingDto } from './dto/create-comment.dto';
import { GrantEditDto } from './dto/grant-edit.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthUser } from '../common/interfaces/auth-user.interface';

@ApiTags('tasks')
@ApiBearerAuth()
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Post()
  @ApiOperation({ summary: 'Create a task and optionally assign it' })
  create(@Body() dto: CreateTaskDto, @CurrentUser() actor: AuthUser) {
    return this.tasks.create(dto, actor);
  }

  @Get()
  @ApiOperation({ summary: 'List tasks visible to the current user' })
  findAll(@Query() query: QueryTasksDto, @CurrentUser() actor: AuthUser) {
    return this.tasks.findAll(query, actor);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Dashboard counts for the current user' })
  stats(@CurrentUser() actor: AuthUser) {
    return this.tasks.stats(actor);
  }

  @Get('inbox')
  inbox(@CurrentUser() actor: AuthUser) {
    return this.tasks.inbox(actor);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.findOne(id, actor);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.update(id, dto, actor);
  }

  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.remove(id, actor);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Change status (assignees allowed)' })
  changeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStatusDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.changeStatus(id, dto.status, actor, dto.feedback);
  }

  @Post(':id/assignments')
  @ApiOperation({ summary: 'Add or replace task assignments' })
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignTaskDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.assign(id, dto, actor);
  }

  @Delete(':id/assignments/:assignmentId')
  removeAssignment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.removeAssignment(id, assignmentId, actor);
  }

  @Post(':id/edit-grants')
  @ApiOperation({ summary: 'Grant an employee edit access to this task' })
  addEditGrant(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GrantEditDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.addEditGrant(id, dto.userId, actor);
  }

  @Delete(':id/edit-grants/:userId')
  removeEditGrant(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.removeEditGrant(id, userId, actor);
  }

  @Get(':id/participants')
  participants(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.tasks.participants(id, actor);
  }

  @Post(':id/typing')
  typing(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TypingDto, @CurrentUser() actor: AuthUser) {
    return this.tasks.typing(id, actor, dto.state);
  }

  @Post(':id/comments/:commentId/reaction')
  react(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body() dto: ReactionDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.react(id, commentId, dto.emoji, actor);
  }

  @Post(':id/comments/:commentId/resolve')
  resolveHelp(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.resolveHelp(id, commentId, actor);
  }

  @Get(':id/receipts')
  receipts(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.tasks.receipts(id, actor);
  }

  @Post(':id/receipts')
  acknowledge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CommentReceiptDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.acknowledge(id, dto, actor);
  }

  @Post(':id/comments')
  @ApiConsumes('application/json', 'multipart/form-data')
  @UseInterceptors(FileInterceptor('file', {
    limits: { files: 1, fileSize: 10 * 1024 * 1024, fields: 4, fieldSize: 16384 },
  }))
  addComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateCommentDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.addComment(id, dto.body?.trim() ?? '', actor, dto.replyToId, file, dto.mentionIds, dto.helperId);
  }

  @Get(':id/comments/:commentId/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async downloadChatFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentUser() actor: AuthUser,
  ) {
    const file = await this.tasks.chatFile(id, commentId, actor);
    return new StreamableFile(file.content, {
      type: file.mimeType,
      length: file.fileSize,
      disposition: "attachment; filename*=UTF-8''" + encodeURIComponent(file.fileName).replace(/'/g, '%27'),
    });
  }

  @Get(':id/comments')
  listComments(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.listComments(id, actor);
  }

  @Get(':id/activity')
  listActivity(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.tasks.listActivity(id, actor);
  }
}
