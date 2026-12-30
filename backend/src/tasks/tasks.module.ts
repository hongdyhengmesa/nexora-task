import { Module } from '@nestjs/common';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';
import { TaskPermissionsService } from './task-permissions.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [NotificationsModule],
  controllers: [TasksController],
  providers: [TasksService, TaskPermissionsService],
  exports: [TasksService, TaskPermissionsService],
})
export class TasksModule {}
