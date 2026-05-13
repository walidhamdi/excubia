import { Controller, Post, Get, Body, Headers } from '@nestjs/common';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  login(@Body() data: { email: string; password: string }) {
    return this.authService.login(data.email, data.password);
  }

  @Get('me')
  me(@Headers('authorization') auth: string) {
    const token = auth?.replace('Bearer ', '');
    return this.authService.me(token);
  }

  @Post('verify-password')
  async verifyPassword(
    @Headers('authorization') auth: string,
    @Body() data: { password: string }
  ) {
    const token = auth?.replace('Bearer ', '');
    const user = await this.authService.me(token);
    if (!user) return { valid: false, reason: 'not_authenticated' };
    const result = await this.authService.login(user.email, data.password);
    return { valid: !!result?.token, userId: user.id, userName: user.name };
  }
}