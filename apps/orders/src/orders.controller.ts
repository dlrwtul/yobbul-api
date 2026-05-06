import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OrdersService } from './orders.service';
import { JwtVerifyGuard, RolesGuard, CurrentUser, Roles } from '@app/common';
import type { JwtPayload } from '@app/common';
import { EstimateOrderDto } from './dto/estimate-order.dto';
import { CreateOrderDto } from './dto/create-order.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { RateOrderDto } from './dto/rate-order.dto';
import { ConfirmPickupDto } from './dto/confirm-pickup.dto';
import { ConfirmDeliveryDto } from './dto/confirm-delivery.dto';
import { ListOrdersDto } from './dto/list-orders.dto';

@Controller('orders')
@UseGuards(JwtVerifyGuard, RolesGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    // Reflector needed by RolesGuard when used as instance
    private readonly reflector: Reflector,
  ) {}

  @Post('estimate')
  @Roles('client', 'driver')
  @HttpCode(HttpStatus.OK)
  estimate(@Body() dto: EstimateOrderDto) {
    return this.ordersService.estimate(dto);
  }

  @Post()
  @Roles('client')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateOrderDto, @CurrentUser() user: JwtPayload) {
    return this.ordersService.create(dto, user.sub);
  }

  @Get()
  @Roles('client')
  list(@Query() query: ListOrdersDto, @CurrentUser() user: JwtPayload) {
    return this.ordersService.list(query, user.sub);
  }

  @Get(':id')
  @Roles('client', 'driver')
  findOne(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    const role = user.roles[0] ?? 'client';
    return this.ordersService.findOne(id, user.sub, role);
  }

  @Patch(':id/cancel')
  @Roles('client')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id') id: string,
    @Body() dto: CancelOrderDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.ordersService.cancel(id, dto, user.sub);
  }

  @Patch(':id/rate')
  @Roles('client')
  @HttpCode(HttpStatus.OK)
  rate(
    @Param('id') id: string,
    @Body() dto: RateOrderDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.ordersService.rate(id, dto, user.sub);
  }

  @Post(':id/confirm-pickup')
  @Roles('driver')
  @HttpCode(HttpStatus.OK)
  confirmPickup(
    @Param('id') id: string,
    @Body() dto: ConfirmPickupDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.ordersService.confirmPickup(id, dto, user.sub);
  }

  @Post(':id/confirm-delivery')
  @Roles('driver')
  @HttpCode(HttpStatus.OK)
  confirmDelivery(
    @Param('id') id: string,
    @Body() dto: ConfirmDeliveryDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.ordersService.confirmDelivery(id, dto, user.sub);
  }
}
