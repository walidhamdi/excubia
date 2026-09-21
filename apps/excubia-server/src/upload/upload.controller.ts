import { Controller, Post, Body } from '@nestjs/common';
import { UploadService } from './upload.service';
import { ValidatedBody } from '../common/validation.pipe';
import { uploadSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';

@Controller('upload')
export class UploadController {
  constructor(private readonly uploadService: UploadService) {}

  @RequirePermission('upload:create')
  @Post('photo')
  async uploadPhoto(@ValidatedBody(uploadSchema) data: { base64: string; filename: string; ticketId?: string }) {
    const url = await this.uploadService.uploadBase64(data.base64, data.filename || 'photo.jpg', 'image/jpeg');
    return { url, filename: data.filename };
  }

  @RequirePermission('upload:create')
  @Post('audio')
  async uploadAudio(@ValidatedBody(uploadSchema) data: { base64: string; filename: string; ticketId?: string }) {
    const url = await this.uploadService.uploadBase64(data.base64, data.filename || 'audio.m4a', 'audio/mp4');
    return { url, filename: data.filename };
  }
}