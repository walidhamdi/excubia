import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Minio from 'minio';
import type { AppConfig } from '../config/configuration';

@Injectable()
export class UploadService implements OnModuleInit {
  private readonly logger = new Logger(UploadService.name);
  private client!: Minio.Client;
  private bucket!: string;
  private publicUrl!: string;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  onModuleInit() {
    const minio = this.configService.get('minio', { infer: true });

    this.client = new Minio.Client({
      endPoint: minio.endpoint,
      port: minio.port,
      useSSL: minio.useSsl,
      accessKey: minio.accessKey,
      secretKey: minio.secretKey,
    });
    this.bucket = minio.bucket;
    this.publicUrl = minio.publicUrl;

    void this.initBucket();
  }

  private async initBucket() {
    try {
      const exists = await this.client.bucketExists(this.bucket);
      if (!exists) {
        await this.client.makeBucket(this.bucket);
        const policy = {
          Version: '2012-10-17',
          Statement: [{
            Effect: 'Allow',
            Principal: { AWS: ['*'] },
            Action: ['s3:GetObject'],
            Resource: [`arn:aws:s3:::${this.bucket}/*`],
          }],
        };
        await this.client.setBucketPolicy(this.bucket, JSON.stringify(policy));
      }
      this.logger.log(`Bucket ${this.bucket} ready`);
    } catch (error) {
      this.logger.error(`Bucket init failed: ${this.bucket}`, error as Error);
    }
  }

  async uploadFile(buffer: Buffer, filename: string, mimetype: string): Promise<string> {
    const path = `uploads/${Date.now()}-${filename}`;
    await this.client.putObject(this.bucket, path, buffer, buffer.length, { 'Content-Type': mimetype });
    return `${this.publicUrl}/${this.bucket}/${path}`;
  }

  async uploadBase64(base64: string, filename: string, mimetype: string): Promise<string> {
    const buffer = Buffer.from(base64, 'base64');
    return this.uploadFile(buffer, filename, mimetype);
  }
}
