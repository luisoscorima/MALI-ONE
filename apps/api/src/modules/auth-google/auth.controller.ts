import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import { User } from '@prisma/client';
import { Request, Response } from 'express';
import { Public } from '../../core/guards/public.decorator';
import { AuthService } from './auth.service';
import { isLocalDevAuth } from './jwt.strategy';
import { UpdateAccentThemeDto } from './dto/update-accent-theme.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Get('google')
  @UseGuards(AuthGuard('google'))
  googleAuth() {
    return;
  }

  @Public()
  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  googleCallback(@Req() req: Request, @Res() res: Response) {
    const user = req.user as User;
    if (!user) {
      throw new UnauthorizedException();
    }

    this.startSession(user, res);
  }

  /** Local: usuarios con los que se puede entrar sin Google. 404 fuera de local. */
  @Public()
  @Get('dev-users')
  devUsers() {
    if (!isLocalDevAuth(this.config)) throw new NotFoundException();
    return this.authService.listUsersForDevLogin();
  }

  /** Local: entra como el usuario elegido, sin Google. 404 fuera de local. */
  @Public()
  @Get('dev-login')
  async devLogin(@Query('email') email: string, @Res() res: Response) {
    if (!isLocalDevAuth(this.config)) throw new NotFoundException();
    const user = await this.authService.findUserByEmail(String(email ?? ''));
    if (!user) throw new NotFoundException('Usuario no encontrado');
    this.startSession(user, res);
  }

  private startSession(user: User, res: Response) {
    const token = this.authService.signToken(user);
    const cookieDomain = this.config.get<string>('COOKIE_DOMAIN');
    const isProduction = this.config.get<string>('NODE_ENV') === 'production';

    res.cookie('mali_one_token', token, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      domain: cookieDomain || undefined,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
    });

    const appUrl = this.config.getOrThrow<string>('APP_URL').replace(/\/$/, '');
    res.redirect(`${appUrl}/`);
  }

  @Get('me')
  me(@Req() req: Request) {
    const user = req.user as User;
    return this.authService.toAuthUser(user);
  }

  @Put('me/accent-theme')
  updateAccentTheme(@Req() req: Request, @Body() body: UpdateAccentThemeDto) {
    const user = req.user as User;
    return this.authService.updateAccentTheme(user.id, body.accentTheme);
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    const cookieDomain = this.config.get<string>('COOKIE_DOMAIN');
    res.clearCookie('mali_one_token', {
      httpOnly: true,
      path: '/',
      domain: cookieDomain || undefined,
    });
    return { ok: true };
  }
}
