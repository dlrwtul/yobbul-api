import { EmailChannel } from './email.channel';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

jest.mock('nodemailer');
const mockedNodemailer = jest.mocked(nodemailer);

const sendMail = jest.fn();

beforeEach(() => {
  (mockedNodemailer.createTransport as jest.Mock).mockReturnValue({
    sendMail: sendMail.mockResolvedValue({ messageId: 'test' }),
  });
  jest.clearAllMocks();
});

const makeConfig = (env: string) =>
  ({
    get: jest.fn((k: string, d?: unknown) => {
      const cfg: Record<string, unknown> = {
        NODE_ENV: env,
        SMTP_HOST: 'localhost', SMTP_PORT: 1025,
        SMTP_FROM: 'noreply@yobbul.sn',
      };
      return k in cfg ? cfg[k] : d;
    }),
    getOrThrow: jest.fn((k: string) => ({
      SMTP_HOST: 'smtp.example.com', SMTP_USER: 'user', SMTP_PASS: 'pass',
    }[k])),
  }) as unknown as ConfigService;

describe('EmailChannel', () => {
  it('en dev, crée un transporter MailHog (port 1025)', async () => {
    (mockedNodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMail.mockResolvedValue({}),
    });
    new EmailChannel(makeConfig('development'));
    expect(mockedNodemailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ host: 'localhost', port: 1025, ignoreTLS: true }),
    );
  });

  it('en production, crée un transporter SMTP sécurisé', async () => {
    (mockedNodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMail.mockResolvedValue({}),
    });
    new EmailChannel(makeConfig('production'));
    expect(mockedNodemailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ secure: true, auth: expect.any(Object) }),
    );
  });

  it('send() appelle transporter.sendMail', async () => {
    (mockedNodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMail.mockResolvedValue({ messageId: 'id' }),
    });
    const ch = new EmailChannel(makeConfig('development'));
    await ch.send('client@example.com', 'Sujet', '<p>Bonjour</p>');
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'client@example.com',
        subject: 'Sujet',
        html: '<p>Bonjour</p>',
      }),
    );
  });

  it('ne lève pas d\'erreur si sendMail échoue', async () => {
    (mockedNodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMail.mockRejectedValueOnce(new Error('SMTP down')),
    });
    const ch = new EmailChannel(makeConfig('development'));
    await expect(ch.send('x@y.com', 's', 'b')).resolves.toBeUndefined();
  });
});
