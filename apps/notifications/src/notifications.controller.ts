import { Controller, Post, Body, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { JwtVerifyGuard, RolesGuard, Roles } from '@app/common';
import { BulkPushDto } from './dto/bulk-push.dto';

@Controller('notifications')
@UseGuards(JwtVerifyGuard, RolesGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post('push/bulk')
  @Roles('admin', 'super_admin')
  @HttpCode(HttpStatus.OK)
  bulkPush(@Body() dto: BulkPushDto) {
    return this.notificationsService.bulkPush(dto);
  }
}
