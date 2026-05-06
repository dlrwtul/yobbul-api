import { Controller, Get, Patch, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { JwtVerifyGuard, RolesGuard, Roles, CurrentUser, JwtPayload } from '@app/common';
import { AdminOrdersService } from './admin-orders.service';

@Controller('orders')
@UseGuards(JwtVerifyGuard, RolesGuard)
@Roles('admin', 'super_admin', 'dispatcher', 'support_agent')
export class AdminOrdersController {
  constructor(private readonly svc: AdminOrdersService) {}

  @Get()
  list(
    @Query('status') status?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('paymentMethod') paymentMethod?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.svc.list({
      status: status ? status.split(',') : undefined,
      dateFrom, dateTo, paymentMethod, search,
      page: page ? +page : 1,
      limit: limit ? +limit : 50,
    });
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.svc.getDetail(id);
  }

  @Patch(':id/reassign')
  reassign(@Param('id') id: string, @Body('driverId') driverId: string) {
    return this.svc.reassign(id, driverId);
  }

  @Patch(':id/force-status')
  forceStatus(@Param('id') id: string, @Body('status') status: string, @Body('note') note: string) {
    return this.svc.forceStatus(id, status, note);
  }

  @Patch(':id/cancel')
  cancel(@Param('id') id: string, @Body('reason') reason: string) {
    return this.svc.cancel(id, reason);
  }

  @Post(':id/refund')
  refund(@Param('id') id: string, @Body() body: { amount: number; reason: string; reasonNote?: string; channel: string }) {
    return this.svc.refund(id, body);
  }

  @Post(':id/notes')
  addNote(@Param('id') id: string, @Body('text') text: string, @CurrentUser() user: JwtPayload) {
    return this.svc.addNote(id, text, user);
  }
}
