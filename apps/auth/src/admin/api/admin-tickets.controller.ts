import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { JwtVerifyGuard, RolesGuard, Roles, CurrentUser, JwtPayload } from '@app/common';
import { AdminTicketsService } from './admin-tickets.service';

@Controller()
@UseGuards(JwtVerifyGuard, RolesGuard)
@Roles('admin', 'super_admin', 'support_agent')
export class AdminTicketsController {
  constructor(private readonly svc: AdminTicketsService) {}

  @Get('tickets')
  list(@Query() params: any) { return this.svc.list(params); }

  @Get('tickets/urgent-unassigned-count')
  urgentCount() { return this.svc.urgentUnassignedCount(); }

  @Get('tickets/:id')
  get(@Param('id') id: string) { return this.svc.getDetail(id); }

  @Post('tickets/:id/reply')
  reply(@Param('id') id: string, @Body() body: { message: string; internal?: boolean }, @CurrentUser() user: JwtPayload) {
    return this.svc.reply(id, body, user);
  }

  @Patch('tickets/:id')
  update(@Param('id') id: string, @Body() body: any) { return this.svc.update(id, body); }

  @Patch('tickets/:id/assign')
  assign(@Param('id') id: string, @Body('agentId') agentId: string) { return this.svc.assign(id, agentId); }

  @Post('tickets/:id/escalate')
  escalate(@Param('id') id: string, @Body('note') note: string, @CurrentUser() user: JwtPayload) { return this.svc.escalate(id, note, user); }

  @Post('tickets/:id/credit')
  credit(@Param('id') id: string, @Body() body: { amount: number; note: string }) { return this.svc.credit(id, body); }

  @Get('admin/agents')
  agents() { return this.svc.listAgents(); }

  @Post('ai/support-suggestions')
  aiSuggestions(@Body() body: any) { return this.svc.aiSuggestions(body); }
}
