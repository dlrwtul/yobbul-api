import { S3UploadService } from './s3-upload.service';
import { ConfigService } from '@nestjs/config';

const makeConfig = (env: string) =>
  ({
    get: jest.fn((k: string, d?: unknown) => {
      const cfg: Record<string, unknown> = {
        NODE_ENV: env, AWS_BUCKET_NAME: 'test-bucket',
        AWS_CLOUDFRONT_URL: 'https://cdn.test', AWS_REGION: 'us-east-1',
        AWS_ACCESS_KEY_ID: 'key', AWS_SECRET_ACCESS_KEY: 'secret',
      };
      return k in cfg ? cfg[k] : d;
    }),
  }) as unknown as ConfigService;

describe('S3UploadService (drivers)', () => {
  it('retourne URL mock en dev', async () => {
    const svc = new S3UploadService(makeConfig('development'));
    const url = await svc.uploadBase64('aGVsbG8=', 'kyc/user/cni.jpg');
    expect(url).toContain('cdn.test');
    expect(url).toContain('cni.jpg');
  });
});
