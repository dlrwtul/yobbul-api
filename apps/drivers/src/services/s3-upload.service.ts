import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

@Injectable()
export class S3UploadService {
  private readonly logger = new Logger(S3UploadService.name);
  private readonly client: S3Client | null;
  private readonly bucket: string;
  private readonly cdnUrl: string;
  private readonly isDev: boolean;

  constructor(config: ConfigService) {
    this.isDev = config.get<string>('NODE_ENV') !== 'production';
    this.bucket = config.get<string>('AWS_BUCKET_NAME', 'yobbul-uploads-dev');
    this.cdnUrl = config.get<string>('AWS_CLOUDFRONT_URL', 'https://cdn.yobbul.sn');

    this.client = !this.isDev
      ? new S3Client({
          region: config.get<string>('AWS_REGION', 'af-south-1'),
          credentials: {
            accessKeyId: config.get<string>('AWS_ACCESS_KEY_ID', ''),
            secretAccessKey: config.get<string>('AWS_SECRET_ACCESS_KEY', ''),
          },
        })
      : null;
  }

  async uploadBase64(base64: string, key: string): Promise<string> {
    if (this.isDev || !this.client) {
      this.logger.debug(`[DEV] S3 upload skipped → ${key}`);
      return `${this.cdnUrl}/dev/${key}`;
    }

    const buffer = Buffer.from(base64, 'base64');
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: 'image/jpeg',
      }),
    );
    return `${this.cdnUrl}/${key}`;
  }
}
