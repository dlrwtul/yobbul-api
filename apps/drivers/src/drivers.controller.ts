import {
  Controller, Post, Get, Put, Body, Param, UseGuards, HttpCode, HttpStatus,
} from '@nestjs/common';
import { DriversService } from './drivers.service';
import { JwtVerifyGuard, Roles, RolesGuard, CurrentUser } from '@app/common';
import type { JwtPayload } from '@app/common';
import { Reflector } from '@nestjs/core';
import { RegisterDriverDto } from './dto/register-driver.dto';
import { UpdateLocationDto } from './dto/update-location.dto';
import { RejectMissionDto } from './dto/reject-mission.dto';

@Controller('drivers')
@UseGuards(JwtVerifyGuard, RolesGuard)
export class DriversController {
  constructor(
    private readonly driversService: DriversService,
    private readonly reflector: Reflector,
  ) {}

  @Post('register')
  @Roles('driver', 'client')
  @HttpCode(HttpStatus.CREATED)
  register(@Body() dto: RegisterDriverDto, @CurrentUser() user: JwtPayload) {
    return this.driversService.register(dto, user.sub);
  }

  @Get('me')
  @Roles('driver')
  getProfile(@CurrentUser() user: JwtPayload) {
    return this.driversService.getProfile(user.sub);
  }

  @Put('me/online')
  @Roles('driver')
  @HttpCode(HttpStatus.OK)
  goOnline(@Body() body: { lat: number; lng: number }, @CurrentUser() user: JwtPayload) {
    return this.driversService.goOnline(user.sub, body.lat, body.lng);
  }

  @Put('me/offline')
  @Roles('driver')
  @HttpCode(HttpStatus.OK)
  goOffline(@CurrentUser() user: JwtPayload) {
    return this.driversService.goOffline(user.sub);
  }

  @Put('me/location')
  @Roles('driver')
  @HttpCode(HttpStatus.OK)
  updateLocation(@Body() dto: UpdateLocationDto, @CurrentUser() user: JwtPayload) {
    return this.driversService.updateLocation(dto, user.sub);
  }

  @Post('missions/:order_id/accept')
  @Roles('driver')
  @HttpCode(HttpStatus.OK)
  acceptMission(@Param('order_id') orderId: string, @CurrentUser() user: JwtPayload) {
    return this.driversService.acceptMission(orderId, user.sub);
  }

  @Post('missions/:order_id/reject')
  @Roles('driver')
  @HttpCode(HttpStatus.OK)
  rejectMission(
    @Param('order_id') orderId: string,
    @Body() dto: RejectMissionDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.driversService.rejectMission(orderId, dto, user.sub);
  }
}
