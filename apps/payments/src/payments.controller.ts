import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
  Headers,
} from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { JwtVerifyGuard, RolesGuard, Roles, CurrentUser } from '@app/common';
import type { JwtPayload } from '@app/common';
import { WaveWebhookDto } from './dto/wave-webhook.dto';
import { CinetPayWebhookDto } from './dto/cinetpay-webhook.dto';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('webhooks/wave')
  @HttpCode(HttpStatus.OK)
  async handleWaveWebhook(
    @Body() dto: WaveWebhookDto,
    @Headers('wave-signature') signature: string,
  ) {
    return this.paymentsService.handleWaveWebhook(dto, signature);
  }

  @Post('webhooks/cinetpay')
  @HttpCode(HttpStatus.OK)
  async handleCinetPayWebhook(@Body() dto: CinetPayWebhookDto) {
    return this.paymentsService.handleCinetPayWebhook(dto);
  }

  @Get('earnings/me')
  @UseGuards(JwtVerifyGuard, RolesGuard)
  @Roles('driver')
  async getMyEarnings(@CurrentUser() user: JwtPayload) {
    return this.paymentsService.getDriverEarnings(user.sub);
  }

  @Get('earnings/:driverId')
  @UseGuards(JwtVerifyGuard, RolesGuard)
  @Roles('admin', 'super_admin')
  async getDriverEarnings(@Param('driverId') driverId: string) {
    return this.paymentsService.getDriverEarnings(driverId);
  }
}
