import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from './core/prisma/prisma.module';
import { QrModule } from './core/qr/qr.module';
import { RedisModule } from './core/redis/redis.module';
import { S3Module } from './core/s3/s3.module';
import { BackgroundJobsModule } from './core/background-jobs/background-jobs.module';
import { EventLoopLagService } from './core/observability/event-loop-lag.service';
import { HttpTimingInterceptor } from './core/observability/http-timing.interceptor';
import { RequestIdMiddleware } from './core/observability/request-id.middleware';
import { JwtAuthGuard } from './core/guards/jwt-auth.guard';
import { ModuleGuard } from './core/guards/module.guard';
import { PermissionGuard } from './core/guards/permission.guard';
import { RolesGuard } from './core/guards/roles.guard';
import { SuperAdminGuard } from './core/guards/super-admin.guard';
import { HealthController } from './health.controller';
import { AdminAuditModule } from './modules/admin-audit/admin-audit.module';
import { AppUsersModule } from './modules/app-users/app-users.module';
import { AuthGoogleModule } from './modules/auth-google/auth-google.module';
import { GoogleAdminModule } from './modules/google-admin/google-admin.module';
import { LinksModule } from './modules/links/links.module';
import { S3ManagerModule } from './modules/s3-manager/s3-manager.module';
import { WidgetsModule } from './modules/widgets/widgets.module';
import { PamModule } from './modules/pam/pam.module';
import { ScreenCastModule } from './modules/screen-cast/screen-cast.module';
import { BsaleModule } from './modules/bsale/bsale.module';
import { CrmClientModule } from './modules/crm/crm-client.module';
import { NewslettersModule } from './modules/newsletters/newsletters.module';
import { LandingsModule } from './modules/landings/landings.module';
import { CrmPamModule } from './modules/crm-pam/crm-pam.module';
import { CatalogEducacionModule } from './modules/catalog-educacion/catalog-educacion.module';
import { CrmEducacionModule } from './modules/crm-educacion/crm-educacion.module';
import { TodosModule } from './modules/todos/todos.module';
import { SftpgoFilesModule } from './modules/sftpgo-files/sftpgo-files.module';
import { TreasuryModule } from './modules/treasury/treasury.module';
import { MalichimpModule } from './modules/malichimp/malichimp.module';
import { EmailDeliveryModule } from './core/email-delivery/email-delivery.module';
import { InternalCommunicationsModule } from './modules/internal-communications/internal-communications.module';
import { BrandSpinnerModule } from './modules/brand-spinner/brand-spinner.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    PrismaModule,
    RedisModule,
    BackgroundJobsModule,
    S3Module,
    QrModule,
    EmailDeliveryModule,
    CrmClientModule,
    AuthGoogleModule,
    GoogleAdminModule,
    LinksModule,
    S3ManagerModule,
    AppUsersModule,
    AdminAuditModule,
    WidgetsModule,
    PamModule,
    ScreenCastModule,
    BsaleModule,
    NewslettersModule,
    LandingsModule,
    CrmPamModule,
    CrmEducacionModule,
    CatalogEducacionModule,
    TodosModule,
    SftpgoFilesModule,
    TreasuryModule,
    MalichimpModule,
    InternalCommunicationsModule,
    BrandSpinnerModule,
  ],
  controllers: [HealthController],
  providers: [
    EventLoopLagService,
    { provide: APP_INTERCEPTOR, useClass: HttpTimingInterceptor },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: ModuleGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_GUARD, useClass: SuperAdminGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
