/**
 * ADR-001 Approved Architecture:
 * Direct Orbita Launcher bypasses Cloud token requirements entirely by
 * spawning the local Orbita binary with CleanLaunchPayload and injecting
 * configurations via Chrome DevTools Protocol (CDP).
 */
export class LaunchCredentialProvider {
  async getProfileScopedCredential(_gologinProfileId: string): Promise<string> {
    return 'direct-orbita-local-execution';
  }
}

export const launchCredentialProvider = new LaunchCredentialProvider();
