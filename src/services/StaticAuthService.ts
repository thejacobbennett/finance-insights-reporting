import type { AuthUser, IAuthService } from './IAuthService';

const DEMO_USER: AuthUser = { id: 'demo', email: 'demo@example.com', name: 'Demo Viewer' };

/** The static build's auth (see staticData.ts): always signed in as a demo viewer, nothing to sign into. */
export class StaticAuthService implements IAuthService {
  readonly fabricAuthEnabled = false;

  async signIn(): Promise<AuthUser> {
    return DEMO_USER;
  }

  async signOut(): Promise<void> {}

  async getCurrentUser(): Promise<AuthUser | null> {
    return DEMO_USER;
  }

  async initEmbeddedAuth(): Promise<AuthUser | null> {
    return null;
  }
}
