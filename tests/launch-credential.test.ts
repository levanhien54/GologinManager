import { describe, expect, it } from 'vitest';
import { launchCredentialProvider } from '../src/desktop/main/services/launch-credential.provider';

describe('desktop GoLogin credential boundary (ADR-001 Direct Execution)', () => {
  it('operates in direct local execution mode without requiring cloud tokens', async () => {
    const credential = await launchCredentialProvider.getProfileScopedCredential('profile-1');
    expect(credential).toBe('direct-orbita-local-execution');
  });
});
