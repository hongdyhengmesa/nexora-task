import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { diskStorage, memoryStorage } from 'multer';
import { randomUUID } from 'crypto';
import { mkdirSync } from 'fs';
import { extname, join } from 'path';
import { AttachmentsController } from './attachments.controller';
import { AttachmentsService } from './attachments.service';
import { TasksModule } from '../tasks/tasks.module';

@Module({
  imports: [
    TasksModule,
    MulterModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const uploadDir = join(
          process.cwd(),
          config.get<string>('UPLOAD_DIR') || './uploads',
        );
        return {
          storage: config.get('DATABASE_ATTACHMENTS') === 'true' ? memoryStorage() : diskStorage({
            destination: (_req, _file, cb) => {
              mkdirSync(uploadDir, { recursive: true });
              cb(null, uploadDir);
            },
            filename: (_req, file, cb) => {
              const safeBase = file.originalname
                .replace(extname(file.originalname), '')
                .replace(/[^a-zA-Z0-9-_]/g, '_')
                .slice(0, 60);
              cb(null, `${Date.now()}-${randomUUID()}-${safeBase}${extname(file.originalname)}`);
            },
          }),
          limits: {
            fileSize:
              (Number(config.get<string>('MAX_FILE_SIZE_MB')) || 10) *
              1024 *
              1024,
          },
        };
      },
    }),
  ],
  controllers: [AttachmentsController],
  providers: [AttachmentsService],
})
export class AttachmentsModule {}
