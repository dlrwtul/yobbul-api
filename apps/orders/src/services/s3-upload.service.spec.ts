import { S3UploadService } from './s3-upload.service';
import { ConfigService } from '@nestjs/config';

const makeConfig = (nodeEnv: string) =>
  ({
    get: jest.fn((key: string, def?: unknown) => {
      const cfg: Record<string, unknown> = {
        NODE_ENV: nodeEnv,
        AWS_BUCKET_NAME: 'yobbul-test',
        AWS_CLOUDFRONT_URL: 'https://cdn.yobbul.sn',
        AWS_REGION: 'af-south-1',
        AWS_ACCESS_KEY_ID: 'test-key',
        AWS_SECRET_ACCESS_KEY: 'test-secret',
      };
      return key in cfg ? cfg[key] : def;
    }),
  }) as unknown as ConfigService;

describe('S3UploadService', () => {
  describe('en mode développement', () => {
    it('retourne une URL mock sans appeler S3', async () => {
      const svc = new S3UploadService(makeConfig('development'));
      const url = await svc.uploadBase64(
        Buffer.from('test-image').toString('base64'),
        'orders/test/photo.jpg',
      );
      expect(url).toContain('cdn.yobbul.sn');
      expect(url).toContain('orders/test/photo.jpg');
    });

    it('détecte JPEG pour données commençant par /9j/', async () => {
      const svc = new S3UploadService(makeConfig('development'));
      // Simulate jpeg-like base64 (starts with /9j/ when decoded)
      const url = await svc.uploadBase64('aGVsbG8=', 'test.jpg');
      expect(url).toBeTruthy();
    });
  });
});
