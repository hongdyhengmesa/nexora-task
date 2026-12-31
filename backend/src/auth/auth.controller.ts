import type { Request } from 'express';
import { client, SecurityService } from '../security/security.service';
import { ForgotPasswordDto, ResetPasswordDto, VerifyResetCodeDto } from './dto/password-reset.dto';
import { PasswordResetService } from './password-reset.service';
import { BadRequestException, Body, Controller, Req, SetMetadata, Get, Header, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthUser } from '../common/interfaces/auth-user.interface';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly security: SecurityService,
    private readonly recovery: PasswordResetService,
  ) {}

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Request a password reset code by email' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.recovery.request(dto.email);
  }

  @Public()
  @Post('verify-reset-code')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Exchange an email code for a single-use password reset token' })
  async verifyResetCode(@Body() dto: VerifyResetCodeDto, @Req() req: Request) {
    try {
      return await this.recovery.verify(dto);
    } catch (error) {
      if (error instanceof BadRequestException) {
        await this.security.event(client(req), 'Failed reset verification', 'warning');
      }
      throw error;
    }
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Consume a reset token and set a new password' })
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    const result = await this.recovery.reset(dto);
    await this.security.event(client(req), 'Password reset', 'warning');
    return result;
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Log in and receive a JWT' })
  login(@Req() req: Request, @Body() dto: LoginDto) {
    return this.auth.login(dto, client(req));
  }

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Self-register as an employee' })
  register(@Req() req: Request, @Body() dto: RegisterDto) {
    return this.auth.register(dto, client(req));
  }

  @Public()
  @Post('accept-invite')
  @ApiOperation({
    summary: 'Accept an email invitation and receive a JWT',
  })
  acceptInvite(@Req() req: Request, @Body() dto: AcceptInvitationDto) {
    return this.auth.acceptInvite(dto, client(req));
  }

  @ApiBearerAuth()
  @SetMetadata('allowEnrollment', true)
  @Get('me')
  @ApiOperation({ summary: 'Get the current user profile' })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }
}
