import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { JwtVerifyGuard, RolesGuard, Roles } from '@app/common';
import { AdminFinanceService } from './admin-finance.service';

@Controller('finance')
@UseGuards(JwtVerifyGuard, RolesGuard)
@Roles('admin', 'super_admin', 'finance')
export class AdminFinanceController {
  constructor(private readonly svc: AdminFinanceService) {}

  @Get('kpis')
  kpis() { return this.svc.kpis(); }

  @Get('revenue-chart')
  revenueChart(@Query('days') days?: string) { return this.svc.revenueChart(days ? +days : 30); }

  @Get('transactions')
  transactions(@Query() params: any) { return this.svc.transactions(params); }

  @Get('payouts/pending')
  pendingPayouts() { return this.svc.pendingPayouts(); }

  @Post('payouts/trigger')
  triggerPayout(@Body('driverId') driverId: string) { return this.svc.triggerPayout(driverId); }

  @Post('payouts/trigger-all')
  triggerAll() { return this.svc.triggerAll(); }

  @Get('promos')
  promos(@Query('page') page?: string, @Query('limit') limit?: string) { return this.svc.promos(page ? +page : 1, limit ? +limit : 50); }

  @Post('promos')
  createPromo(@Body() body: any) { return this.svc.createPromo(body); }

  @Patch('promos/:id/disable')
  disablePromo(@Param('id') id: string) { return this.svc.disablePromo(id); }
}
