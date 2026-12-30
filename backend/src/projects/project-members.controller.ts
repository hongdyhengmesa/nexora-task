import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsIn, MaxLength } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { ProjectMembersService, AssignableRole } from './project-members.service';

class MemberRoleDto {
  @IsIn(['MANAGER', 'MEMBER', 'VIEWER'])
  role: AssignableRole;
}
class InviteDto extends MemberRoleDto {
  @IsEmail()
  @MaxLength(254)
  email: string;
}
class DecisionDto {
  @IsIn(['accept', 'decline'])
  decision: 'accept' | 'decline';
}

@ApiTags('project members')
@ApiBearerAuth()
@Controller()
export class ProjectMembersController {
  constructor(private readonly members: ProjectMembersService) {}

  @Get('project-invitations')
  mine(@CurrentUser() user: AuthUser) {
    return this.members.mine(user);
  }

  @Post('project-invitations/:id/respond')
  respond(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto, @CurrentUser() user: AuthUser) {
    return this.members.respond(id, dto.decision, user);
  }

  @Post('projects/:id/invitations')
  invite(@Param('id', ParseUUIDPipe) id: string, @Body() dto: InviteDto, @CurrentUser() user: AuthUser) {
    return this.members.invite(id, dto.email, dto.role, user);
  }

  @Delete('projects/:id/invitations/:inviteId')
  revoke(@Param('id', ParseUUIDPipe) id: string, @Param('inviteId', ParseUUIDPipe) inviteId: string,
    @CurrentUser() user: AuthUser) {
    return this.members.revoke(id, inviteId, user);
  }

  @Patch('projects/:id/members/:userId')
  change(@Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: MemberRoleDto, @CurrentUser() user: AuthUser) {
    return this.members.change(id, userId, dto.role, user);
  }

  @Delete('projects/:id/members/:userId')
  remove(@Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthUser) {
    return this.members.change(id, userId, null, user);
  }
}
