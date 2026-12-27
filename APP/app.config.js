const base = require('./app.json').expo;

const androidAppId = process.env.ADMOB_ANDROID_APP_ID || 'ca-app-pub-3940256099942544~3347511713';
const iosAppId = process.env.ADMOB_IOS_APP_ID || 'ca-app-pub-3940256099942544~1458002511';
const productionApiUrl = 'https://bloom-chatapp.onrender.com';

if (process.env.REQUIRE_PROD_ADMOB === '1' && (!process.env.ADMOB_ANDROID_APP_ID || !process.env.ADMOB_IOS_APP_ID)) {
  throw new Error('Set ADMOB_ANDROID_APP_ID and ADMOB_IOS_APP_ID for a production store build');
}

module.exports = {
  ...base,
  android: {
    ...base.android,
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
  },
  extra: {
    ...(base.extra || {}),
    ...(process.env.EXPO_PUBLIC_EAS_PROJECT_ID ? { eas: { ...(base.extra?.eas || {}), projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID } } : {}),
    apiUrl: process.env.EXPO_PUBLIC_API_URL || productionApiUrl,
  },
  plugins: base.plugins.map((plugin) =>
    Array.isArray(plugin) && plugin[0] === 'react-native-google-mobile-ads'
      ? ['react-native-google-mobile-ads', { androidAppId, iosAppId }]
      : plugin
  ),
};
