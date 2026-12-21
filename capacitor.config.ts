import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.onestrokeonline.game',
  appName: 'ONE STROKE ONLINE',
  webDir: 'dist',
  plugins: {
    CapacitorSQLite: {
      iosDatabaseLocation: 'Library/OneStrokeSQLite',
      iosExcludeFromBackup: true,
      iosIsEncryption: false
    }
  }
};

export default config;
