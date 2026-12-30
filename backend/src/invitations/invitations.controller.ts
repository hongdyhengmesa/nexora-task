import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { CreateInvitationDto } from './dto/create-invitation.dto';
import { InvitationsService } from './invitations.service';

@ApiTags('invitations')
@ApiBearerAuth()
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Public()
  @Get('verify')
  @ApiOperation({ summary: 'Validate an invitation token (public)' })
  verify(@Query('token') token?: string) {
    if (!token) throw new BadRequestException('token is required');
    return this.invitations.verify(token);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Get()
  @ApiOperation({ summary: 'List invitations visible to the current user' })
  findAll(@CurrentUser() actor: AuthUser) {
    return this.invitations.findAll(actor);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post()
  @ApiOperation({ summary: 'Invite a person by email' })
  create(
    @Body() dto: CreateInvitationDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.invitations.create(dto, actor);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post(':id/resend')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate the token and resend the invitation' })
  resend(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.invitations.resend(id, actor);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Delete(':id')
  @ApiOperation({ summary: 'Revoke a pending invitation' })
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.invitations.revoke(id, actor);
  }
}
