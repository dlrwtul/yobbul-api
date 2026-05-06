import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class AdminEmailService {
  private readonly logger = new Logger(AdminEmailService.name);
  private transporter: nodemailer.Transporter;

  constructor(private readonly config: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: config.get<string>('SMTP_HOST', 'localhost'),
      port: config.get<number>('SMTP_PORT', 1025),
      secure: false,
      ignoreTLS: true,
    });
  }

  async sendInvitation(opts: { to: string; name: string; setPasswordUrl: string }): Promise<void> {
    await this.send({
      to: opts.to,
      subject: 'Bienvenue sur Yobbul Admin — Créez votre mot de passe',
      html: this.inviteTemplate(opts),
    });
  }

  async sendPasswordReset(opts: { to: string; name: string; resetUrl: string }): Promise<void> {
    await this.send({
      to: opts.to,
      subject: 'Yobbul Admin — Réinitialisation de mot de passe',
      html: this.resetTemplate(opts),
    });
  }

  async sendPasswordChanged(opts: { to: string; name: string; ipAddress: string }): Promise<void> {
    await this.send({
      to: opts.to,
      subject: 'Yobbul Admin — Votre mot de passe a été modifié',
      html: this.passwordChangedTemplate(opts),
    });
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  private async send(opts: { to: string; subject: string; html: string }): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: `"Yobbul" <noreply@yobbul.com>`,
        ...opts,
      });
      this.logger.log(`Email envoyé à ${opts.to} — ${opts.subject}`);
    } catch (err) {
      this.logger.error(`Echec envoi email à ${opts.to}`, err);
    }
  }

  // ── Templates ────────────────────────────────────────────────────────────────

  private wrapper(title: string, content: string): string {
    return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr>
      <td style="padding:40px 20px;">
        <table role="presentation" width="600" align="center" cellspacing="0" cellpadding="0"
               style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.08);">

          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#1a1a2e 0%,#16213e 50%,#0f3460 100%);padding:36px 40px;text-align:center;">
              <div style="display:inline-flex;align-items:center;gap:10px;">
                <div style="width:36px;height:36px;background:#e94560;border-radius:8px;display:inline-block;vertical-align:middle;"></div>
                <span style="color:#ffffff;font-size:22px;font-weight:700;vertical-align:middle;letter-spacing:-.5px;">Yobbul Admin</span>
              </div>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding:40px 40px 32px;">
              ${content}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f9f9f7;padding:24px 40px;border-top:1px solid #eeeee9;">
              <p style="margin:0;color:#999;font-size:12px;text-align:center;line-height:1.6;">
                Cet email a été envoyé automatiquement par Yobbul.<br>
                Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.<br>
                <span style="color:#ccc;">© 2025 Yobbul · Dakar, Sénégal</span>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  }

  private inviteTemplate(opts: { name: string; setPasswordUrl: string }): string {
    const content = `
      <h1 style="margin:0 0 8px;color:#1a1a2e;font-size:24px;font-weight:700;">Bienvenue, ${opts.name} 👋</h1>
      <p style="margin:0 0 24px;color:#555;font-size:15px;line-height:1.6;">
        Votre compte administrateur Yobbul a été créé. Cliquez sur le bouton ci-dessous pour définir votre mot de passe et accéder au back-office.
      </p>

      <div style="background:#f9f9f7;border-radius:8px;padding:20px 24px;margin:0 0 28px;">
        <p style="margin:0;color:#888;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.8px;">Ce lien expire dans</p>
        <p style="margin:4px 0 0;color:#1a1a2e;font-size:20px;font-weight:700;">72 heures</p>
      </div>

      <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 28px;">
        <tr>
          <td style="border-radius:8px;background:#e94560;">
            <a href="${opts.setPasswordUrl}"
               style="display:inline-block;padding:14px 32px;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;letter-spacing:-.2px;">
              Créer mon mot de passe →
            </a>
          </td>
        </tr>
      </table>

      <p style="margin:0;color:#aaa;font-size:12px;line-height:1.6;">
        Ou copiez ce lien dans votre navigateur :<br>
        <a href="${opts.setPasswordUrl}" style="color:#e94560;word-break:break-all;">${opts.setPasswordUrl}</a>
      </p>

      <hr style="border:none;border-top:1px solid #eeeee9;margin:28px 0;">

      <div style="display:flex;gap:12px;align-items:flex-start;">
        <div style="width:20px;height:20px;min-width:20px;background:#fff3cd;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;vertical-align:top;margin-top:2px;">
          <span style="color:#856404;font-size:12px;font-weight:700;">!</span>
        </div>
        <p style="margin:0;color:#777;font-size:13px;line-height:1.6;">
          Vous devrez configurer une application d'authentification à deux facteurs (Google Authenticator, Authy…) lors de votre première connexion.
        </p>
      </div>`;
    return this.wrapper('Invitation Yobbul Admin', content);
  }

  private resetTemplate(opts: { name: string; resetUrl: string }): string {
    const content = `
      <h1 style="margin:0 0 8px;color:#1a1a2e;font-size:24px;font-weight:700;">Réinitialisation du mot de passe</h1>
      <p style="margin:0 0 24px;color:#555;font-size:15px;line-height:1.6;">
        Bonjour <strong>${opts.name}</strong>, nous avons reçu une demande de réinitialisation de mot de passe pour votre compte.
      </p>

      <div style="background:#fff8f8;border:1px solid #ffe0e0;border-radius:8px;padding:20px 24px;margin:0 0 28px;">
        <p style="margin:0;color:#888;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.8px;">Ce lien expire dans</p>
        <p style="margin:4px 0 0;color:#e94560;font-size:20px;font-weight:700;">1 heure</p>
      </div>

      <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 28px;">
        <tr>
          <td style="border-radius:8px;background:#1a1a2e;">
            <a href="${opts.resetUrl}"
               style="display:inline-block;padding:14px 32px;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;letter-spacing:-.2px;">
              Réinitialiser mon mot de passe →
            </a>
          </td>
        </tr>
      </table>

      <p style="margin:0 0 24px;color:#aaa;font-size:12px;line-height:1.6;">
        Ou copiez ce lien dans votre navigateur :<br>
        <a href="${opts.resetUrl}" style="color:#e94560;word-break:break-all;">${opts.resetUrl}</a>
      </p>

      <div style="background:#f5f5f0;border-radius:8px;padding:16px 20px;">
        <p style="margin:0;color:#888;font-size:13px;line-height:1.6;">
          <strong style="color:#1a1a2e;">Ce n'était pas vous ?</strong><br>
          Ignorez cet email. Votre mot de passe ne sera pas modifié et ce lien expirera dans 1 heure.
        </p>
      </div>`;
    return this.wrapper('Réinitialisation de mot de passe — Yobbul Admin', content);
  }

  private passwordChangedTemplate(opts: { name: string; ipAddress: string }): string {
    const now = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', dateStyle: 'full', timeStyle: 'short' });
    const content = `
      <div style="text-align:center;margin:0 0 28px;">
        <div style="width:56px;height:56px;background:#d4edda;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;">
          <span style="color:#155724;font-size:24px;">✓</span>
        </div>
      </div>

      <h1 style="margin:0 0 8px;color:#1a1a2e;font-size:22px;font-weight:700;text-align:center;">Mot de passe modifié</h1>
      <p style="margin:0 0 28px;color:#555;font-size:15px;line-height:1.6;text-align:center;">
        Bonjour <strong>${opts.name}</strong>, votre mot de passe a bien été mis à jour.
      </p>

      <div style="background:#f9f9f7;border-radius:8px;padding:20px 24px;margin:0 0 24px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td style="padding:4px 0;"><span style="color:#888;font-size:13px;">Date</span></td>
            <td style="padding:4px 0;text-align:right;"><span style="color:#1a1a2e;font-size:13px;font-weight:600;">${now}</span></td>
          </tr>
          <tr>
            <td style="padding:4px 0;"><span style="color:#888;font-size:13px;">Adresse IP</span></td>
            <td style="padding:4px 0;text-align:right;"><span style="color:#1a1a2e;font-size:13px;font-weight:600;">${opts.ipAddress}</span></td>
          </tr>
        </table>
      </div>

      <div style="background:#fff8f8;border:1px solid #ffe0e0;border-radius:8px;padding:16px 20px;">
        <p style="margin:0;color:#888;font-size:13px;line-height:1.6;">
          <strong style="color:#e94560;">Ce n'était pas vous ?</strong><br>
          Contactez immédiatement votre administrateur système ou écrivez à <a href="mailto:security@yobbul.com" style="color:#e94560;">security@yobbul.com</a>.
        </p>
      </div>`;
    return this.wrapper('Mot de passe modifié — Yobbul Admin', content);
  }
}
