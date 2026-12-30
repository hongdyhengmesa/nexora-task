import {
  Body,
  Header,
  Put,
  UploadedFile,
  UseInterceptors,
  ParseFilePipeBuilder,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { QueryUsersDto } from './dto/query-users.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthUser } from '../common/interfaces/auth-user.interface';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Roles(Role.ADMIN, Role.MANAGER)
  @Get()
  findAll(@Query() query: QueryUsersDto, @CurrentUser() actor: AuthUser) {
    return this.users.findAll(query, actor);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.users.findOne(user.id);
  }

  @Get('me/background')
  @Header('Cache-Control', 'private, no-store')
  background(@CurrentUser() user: AuthUser) {
    return this.users.background(user.id);
  }

  // The browser resizes and converts the selected photo to JPEG before upload.
  @Put('me/background')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: {
    type: 'object',
    required: ['file'],
    properties: { file: { type: 'string', format: 'binary', description: 'JPEG up to 3 MB' } },
  } })
  @UseInterceptors(FileInterceptor('file', {
    limits: { files: 1, fields: 0, fileSize: 3 * 1024 * 1024 },
  }))
  setBackground(
    @CurrentUser() user: AuthUser,
    @UploadedFile(new ParseFilePipeBuilder()
      .addFileTypeValidator({ fileType: /^image\/jpeg$/ })
      .build()) file: Express.Multer.File,
  ) {
    return this.users.setBackground(user.id, file.buffer);
  }

  @Delete('me/background')
  removeBackground(@CurrentUser() user: AuthUser) {
    return this.users.removeBackground(user.id);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.users.findOne(id, actor);
  }

  @Roles(Role.ADMIN)
  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.users.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.users.update(id, dto, actor);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.users.deactivate(id, actor);
  }
}
