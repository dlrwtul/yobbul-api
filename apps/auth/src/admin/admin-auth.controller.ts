import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AdminAuthService } from './services/admin-auth.service';
import {
  AdminLoginDto,
  AdminTotpVerifyDto,
  AdminTotpConfirmDto,
  AdminForgotPasswordDto,
  AdminSetPasswordDto,
} from './dto/admin-auth.dto';

const REFRESH_COOKIE = 'admin_refresh_token';
const COOKIE_PATH = '/api/v1/admin/auth';
const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  maxAge: 7 * 24 * 60 * 60 * 1000,
  path: COOKIE_PATH,
};

@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly adminAuth: AdminAuthService) {}

  // ── Step 1: credentials ──────────────────────────────────────────────────

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: AdminLoginDto) {
    const result = await this.adminAuth.login(dto.email, dto.password);
    return {
      user: {
        id: result.id,
        name: result.name,
        email: result.email,
        role: result.role,
        twoFactorEnabled: !result.needsTotpSetup,
      },
      token: result.preToken,
      expiresIn: 300,
      needsTotpSetup: result.needsTotpSetup,
    };
  }

  // ── Step 2: TOTP verify ───────────────────────────────────────────────────

  @Post('2fa/verify')
  @HttpCode(HttpStatus.OK)
  async verifyTotp(
    @Body() dto: AdminTotpVerifyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const preToken = this.extractBearer(req);
    const tokens = await this.adminAuth.verifyTotp(preToken, dto.code);
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, COOKIE_OPTS);
    return { token: tokens.accessToken, expiresIn: tokens.expiresIn };
  }

  // ── TOTP setup (first-time) ───────────────────────────────────────────────

  @Get('2fa/setup')
  getTotpSetup(@Req() req: Request) {
    const preToken = this.extractBearer(req);
    return this.adminAuth.getTotpSetupData(preToken);
  }

  @Post('2fa/setup/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmTotpSetup(
    @Body() dto: AdminTotpConfirmDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const preToken = this.extractBearer(req);
    const result = await this.adminAuth.confirmTotpSetup(preToken, dto.code1, dto.code2);
    res.cookie(REFRESH_COOKIE, result.refreshToken, COOKIE_OPTS);
    return {
      token: result.accessToken,
      expiresIn: result.expiresIn,
      recoveryCodes: result.recoveryCodes,
    };
  }

  // ── Token refresh ─────────────────────────────────────────────────────────

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rt = this.refreshCookie(req);
    if (!rt) throw new UnauthorizedException({ code: 'session_expired' });
    const tokens = await this.adminAuth.refresh(rt);
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, COOKIE_OPTS);
    return { token: tokens.accessToken, expiresIn: tokens.expiresIn };
  }

  // ── Logout ────────────────────────────────────────────────────────────────

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rt = this.refreshCookie(req);
    if (rt) await this.adminAuth.logout(rt);
    res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
  }

  // ── Forgot password ───────────────────────────────────────────────────────

  @Post('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async forgotPassword(@Body() dto: AdminForgotPasswordDto, @Req() req: Request) {
    const origin = (req.headers['origin'] as string | undefined) ?? 'http://localhost:5173';
    await this.adminAuth.forgotPassword(dto.email, origin);
  }

  // ── Set / Reset password ──────────────────────────────────────────────────

  @Post('set-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  setPassword(@Body() dto: AdminSetPasswordDto, @Req() req: Request) {
    return this.adminAuth.setPassword(dto.token, dto.password, this.clientIp(req), 'set_password');
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  resetPassword(@Body() dto: AdminSetPasswordDto, @Req() req: Request) {
    return this.adminAuth.setPassword(dto.token, dto.password, this.clientIp(req), 'reset_password');
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private extractBearer(req: Request): string {
    const auth = req.headers['authorization'];
    if (!auth?.startsWith('Bearer ')) throw new UnauthorizedException({ code: 'missing_token' });
    return auth.slice(7);
  }

  private refreshCookie(req: Request): string | undefined {
    return (req.cookies as Record<string, string | undefined>)?.[REFRESH_COOKIE];
  }

  private clientIp(req: Request): string {
    return (
      (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ??
      req.socket.remoteAddress ??
      'unknown'
    );
  }
}
