import { Controller, Post, Body } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UploadService } from './upload.service';
import { ValidatedBody } from '../common/validation.pipe';
import { uploadSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';

/**
 * Un televersement peut porter ~50 Mo de base64, soit ~170 fois le cout d'une
 * requete ordinaire en bande passante et en stockage MinIO. Le plafond general
 * (300/min) en laisserait passer 15 Go par minute et par IP. 60/min reste
 * large pour une equipe de terrain derriere une seule IP d'usine.
 */
const UPLOAD_THROTTLE = { default: { limit: 60, ttl: 60_000 } };

@Controller('upload')
@Throttle(UPLOAD_THROTTLE)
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