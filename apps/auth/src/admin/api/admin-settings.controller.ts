import { Controller, Get, Put, Post, Param, Body, UseGuards } from '@nestjs/common';
import { JwtVerifyGuard, RolesGuard, Roles, CurrentUser, JwtPayload } from '@app/common';
import { AdminSettingsService } from './admin-settings.service';

@Controller('settings')
@UseGuards(JwtVerifyGuard, RolesGuard)
@Roles('super_admin')
export class AdminSettingsController {
  constructor(private readonly svc: AdminSettingsService) {}

  @Get('pricing')
  getPricing() { return this.svc.getConfig('pricing'); }

  @Put('pricing')
  updatePricing(@Body() body: any, @CurrentUser() user: JwtPayload) { return this.svc.saveConfig('pricing', body, user); }

  @Get('ai')
  getAI() { return this.svc.getConfig('ai'); }

  @Put('ai')
  updateAI(@Body() body: any, @CurrentUser() user: JwtPayload) { return this.svc.saveConfig('ai', body, user); }

  @Get('history')
  getHistory() { return this.svc.getHistory(); }

  @Post('restore/:snapshotId')
  restore(@Param('snapshotId') snapshotId: string) { return this.svc.restore(snapshotId); }
}
