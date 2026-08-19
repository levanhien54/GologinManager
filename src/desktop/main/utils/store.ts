import Store from 'electron-store';

interface UserPreferences {
  theme: 'dark' | 'light';
  gatewayUrl: string;
  autoCleanCacheOnExit: boolean;
  lastActiveTab: string;
}

export const appStore = new Store<UserPreferences>({
  defaults: {
    theme: 'dark',
    gatewayUrl: 'http://localhost:4000/api/v1',
    autoCleanCacheOnExit: true,
    lastActiveTab: 'profiles',
  },
});
