import { Controller, Get, Patch, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { JwtVerifyGuard, RolesGuard, Roles } from '@app/common';
import { AdminDriversService } from './admin-drivers.service';

@Controller()
@UseGuards(JwtVerifyGuard, RolesGuard)
@Roles('admin', 'super_admin', 'dispatcher', 'kyc_agent')
export class AdminDriversController {
  constructor(private readonly svc: AdminDriversService) {}

  @Get('drivers')
  list(
    @Query('status') status?: string, @Query('level') level?: string,
    @Query('vehicleType') vehicleType?: string, @Query('minRating') minRating?: string,
    @Query('search') search?: string, @Query('page') page?: string, @Query('limit') limit?: string,
  ) {
    return this.svc.list({ status, level, vehicleType, minRating: minRating ? +minRating : undefined, search, page: page ? +page : 1, limit: limit ? +limit : 50 });
  }

  @Get('drivers/:id')
  getProfile(@Param('id') id: string) { return this.svc.getProfile(id); }

  @Patch('drivers/:id/commission')
  setCommission(@Param('id') id: string, @Body('rate') rate: number) { return this.svc.setCommission(id, rate); }

  @Patch('drivers/:id/status')
  changeStatus(@Param('id') id: string, @Body() body: { status: string; duration?: string; justification: string }) {
    return this.svc.changeStatus(id, body);
  }

  @Get('drivers/:id/performance')
  getPerformance(@Param('id') id: string) { return this.svc.getPerformance(id); }

  @Get('drivers/:id/missions')
  getMissions(@Param('id') id: string, @Query('page') page?: string, @Query('limit') limit?: string, @Query('month') month?: string) {
    return this.svc.getMissions(id, { page: page ? +page : 1, limit: limit ? +limit : 20, month });
  }

  @Get('kyc/queue')
  kycQueue() { return this.svc.kycQueue(); }

  @Get('kyc/:id')
  kycGet(@Param('id') id: string) { return this.svc.kycGet(id); }

  @Post('kyc/:id/approve')
  approveKyc(@Param('id') id: string) { return this.svc.approveKyc(id); }

  @Post('kyc/:id/reject')
  rejectKyc(@Param('id') id: string, @Body() body: { reason: string; comment: string }) { return this.svc.rejectKyc(id, body); }
}
