import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { TrackingService } from './tracking.service';
import { JwtVerifyGuard } from '@app/common';

@Controller('tracking')
export class TrackingController {
  constructor(private readonly trackingService: TrackingService) {}

  @Get(':order_id/share-token')
  @UseGuards(JwtVerifyGuard)
  generateShareToken(
    @Param('order_id') orderId: string,
  ) {
    return this.trackingService.generateShareToken(orderId);
  }
}
