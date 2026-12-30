import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { env } from 'src/core/config/env/env';

/** ADR-010: the whole feature answers 404 until `FARM_PROFILE_SOCIAL_ENABLED=true`. */
@Injectable()
export class FarmSocialFlagGuard implements CanActivate {
  canActivate(): boolean {
    if (!env.FARM_PROFILE_SOCIAL_ENABLED) throw new NotFoundException();
    return true;
  }
}
