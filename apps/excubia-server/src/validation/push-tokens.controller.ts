import { Controller, Delete, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { pushTokenSchema } from '../common/schemas';
import { NoPermissionRequired } from '../rbac/permissions.guard';
import { PushService } from './push.service';

/** Enregistrement des appareils mobiles pour le push (Expo). */
@Controller('push/tokens')
export class PushTokensController {
  constructor(private readonly push: PushService) {}

  @NoPermissionRequired('self-service : SON propre appareil')
  @Post()
  register(
    @ValidatedBody(pushTokenSchema) body: { token: string; platform: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.push.register(user.id, body.token, body.platform);
  }

  @NoPermissionRequired('self-service : SON propre appareil')
  @Delete(':token')
  unregister(@Param('token') token: string, @CurrentUser() user: AuthUser) {
    return this.push.unregister(user.id, token);
  }
}
