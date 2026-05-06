import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtVerifyGuard, RolesGuard, Roles } from '@app/common';
import { AdminDashboardService } from './admin-dashboard.service';

@Controller('dashboard')
@UseGuards(JwtVerifyGuard, RolesGuard)
@Roles('admin', 'super_admin', 'dispatcher', 'finance', 'analyst')
export class AdminDashboardController {
  constructor(private readonly svc: AdminDashboardService) {}

  @Get('kpis')
  getKpis() {
    return this.svc.getKpis();
  }

  @Get('orders/timeline')
  getOrdersTimeline(@Query('from') from: string, @Query('to') to: string) {
    return this.svc.getOrdersTimeline(from, to);
  }

  @Get('revenue')
  getRevenue(@Query('from') from: string, @Query('to') to: string) {
    return this.svc.getRevenue(from, to);
  }

  @Get('payments/breakdown')
  getPaymentBreakdown() {
    return this.svc.getPaymentBreakdown();
  }

  @Get('live-map')
  getLiveMap() {
    return this.svc.getLiveMap();
  }
}
