import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SecurityGuard, DeniedFilter } from './security/security.guard';
import { APP_GUARD, APP_FILTER } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { DepartmentsModule } from './departments/departments.module';
import { ProjectsModule } from './projects/projects.module';
import { CategoriesModule } from './categories/categories.module';
import { TasksModule } from './tasks/tasks.module';
import { AttachmentsModule } from './attachments/attachments.module';
import { HealthModule } from './health/health.module';
import { MailModule } from './mail/mail.module';
import { InvitationsModule } from './invitations/invitations.module';
import { NotificationsModule } from './notifications/notifications.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    MailModule,
    InvitationsModule,
    NotificationsModule,
    AuthModule,
    UsersModule,
    DepartmentsModule,
    ProjectsModule,
    CategoriesModule,
    TasksModule,
    AttachmentsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: DeniedFilter },
    { provide: APP_GUARD, useClass: SecurityGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
