import { Module } from '@nestjs/common';
import { PrismaModule } from '@app/prisma';
import { JwtVerifyModule } from '@app/common';
import { Reflector } from '@nestjs/core';

import { AdminDashboardController } from './admin-dashboard.controller';
import { AdminDashboardService } from './admin-dashboard.service';
import { AdminOrdersController } from './admin-orders.controller';
import { AdminOrdersService } from './admin-orders.service';
import { AdminDriversController } from './admin-drivers.controller';
import { AdminDriversService } from './admin-drivers.service';
import { AdminClientsController } from './admin-clients.controller';
import { AdminClientsService } from './admin-clients.service';
import { AdminFinanceController } from './admin-finance.controller';
import { AdminFinanceService } from './admin-finance.service';
import { AdminSettingsController } from './admin-settings.controller';
import { AdminSettingsService } from './admin-settings.service';
import { AdminTicketsController } from './admin-tickets.controller';
import { AdminTicketsService } from './admin-tickets.service';

@Module({
  imports: [PrismaModule, JwtVerifyModule],
  controllers: [
    AdminDashboardController,
    AdminOrdersController,
    AdminDriversController,
    AdminClientsController,
    AdminFinanceController,
    AdminSettingsController,
    AdminTicketsController,
  ],
  providers: [
    AdminDashboardService,
    AdminOrdersService,
    AdminDriversService,
    AdminClientsService,
    AdminFinanceService,
    AdminSettingsService,
    AdminTicketsService,
    Reflector,
  ],
})
export class AdminApiModule {}
