import { Controller, Get, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { JwtVerifyGuard, RolesGuard, Roles } from '@app/common';
import { AdminClientsService } from './admin-clients.service';

@Controller('clients')
@UseGuards(JwtVerifyGuard, RolesGuard)
@Roles('admin', 'super_admin', 'support_agent')
export class AdminClientsController {
  constructor(private readonly svc: AdminClientsService) {}

  @Get()
  list(@Query('search') search?: string, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.svc.list({ search, page: page ? +page : 1, limit: limit ? +limit : 50 });
  }

  @Get(':id')
  get(@Param('id') id: string) { return this.svc.get(id); }

  @Post(':id/credit')
  credit(@Param('id') id: string, @Body() body: { amount: number; reason: string }) { return this.svc.credit(id, body.amount, body.reason); }

  @Post(':id/debit')
  debit(@Param('id') id: string, @Body() body: { amount: number; reason: string }) { return this.svc.debit(id, body.amount, body.reason); }

  @Post(':id/suspend')
  suspend(@Param('id') id: string, @Body() body: { duration: number; reason: string }) { return this.svc.suspend(id, body); }
}
