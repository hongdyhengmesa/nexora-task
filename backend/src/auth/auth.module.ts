import { SecurityService } from '../security/security.service';
import { FactorsService } from '../security/factors.service';
import { SecurityController } from '../security/security.controller';
import { NotificationsModule } from '../notifications/notifications.module';
import { PasswordResetService } from './password-reset.service';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';

@Module({
  imports: [
    PassportModule,
    NotificationsModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET') || 'dev-secret',
        signOptions: {
          expiresIn: (config.get<string>('JWT_EXPIRES_IN') ||
            '1d') as unknown as number,
        },
      }),
    }),
  ],
  controllers: [AuthController, SecurityController],
  exports: [SecurityService],
  providers: [SecurityService, FactorsService, AuthService, JwtStrategy, PasswordResetService],
})
export class AuthModule {}
