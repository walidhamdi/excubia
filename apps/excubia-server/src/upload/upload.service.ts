import { Injectable } from '@nestjs/common';
import * as Minio from 'minio';

@Injectable()
export class UploadService {
  private client: Minio.Client;
  private bucket = 'excubia';

  constructor() {
    this.client = new Minio.Client({
      endPoint: 'localhost',
      port: 9000,
      useSSL: false,
      accessKey: 'excubia',
      secretKey: 'excubia2026',
    });
    this.initBucket();
  }

  private async initBucket() {
    try {
      const exists = await this.client.bucketExists(this.bucket);
      if (!exists) {
        await this.client.makeBucket(this.bucket);
        // Permettre l'accès public en lecture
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
      console.log('[MINIO] Bucket excubia prêt');
    } catch (e) {
      console.error('[MINIO] Erreur init:', e);
    }
  }

  async uploadFile(buffer: Buffer, filename: string, mimetype: string): Promise<string> {
    const path = `uploads/${Date.now()}-${filename}`;
    await this.client.putObject(this.bucket, path, buffer, buffer.length, { 'Content-Type': mimetype });
    return `http://localhost:9000/${this.bucket}/${path}`;
  }

  async uploadBase64(base64: string, filename: string, mimetype: string): Promise<string> {
    const buffer = Buffer.from(base64, 'base64');
    return this.uploadFile(buffer, filename, mimetype);
  }
}