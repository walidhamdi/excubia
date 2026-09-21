import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'excubia:isPublic';

/**
 * Opts a route out of JwtAuthGuard. Access control is fail-closed: every route
 * requires a valid token unless it carries this decorator.
 *
 * Keep the list of public routes short and justified — currently:
 *   - POST /auth/login       (no token can exist yet)
 *   - GET  /                 (health check)
 *   - POST /machines/register(the Jetson holds no JWT; it is authenticated by
 *                             its company enrollment token instead — see
 *                             EnrollmentTokenGuard)
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
