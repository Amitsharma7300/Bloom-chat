import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import type { AdStatus } from './api';

type MobileAdsMod = typeof import('react-native-google-mobile-ads');

let adsMod: MobileAdsMod | null | undefined;

function getAdsModule(): MobileAdsMod | null {
  if (adsMod !== undefined) return adsMod;
  const hasNative = Boolean(
    TurboModuleRegistry?.get?.('RNGoogleMobileAdsModule') ||
    NativeModules?.RNGoogleMobileAdsModule
  );
  if (!hasNative) {
    adsMod = null;
    return null;
  }
  try {
    adsMod = require('react-native-google-mobile-ads') as MobileAdsMod;
  } catch {
    adsMod = null;
  }
  return adsMod;
}

let initialization: Promise<boolean> | null = null;
let showing = false;

async function ready(mod: MobileAdsMod) {
  if (!initialization) {
    initialization = (async () => {
      try {
        const consent = await mod.AdsConsent.gatherConsent();
        if (!consent.canRequestAds) return false;
        await mod.default().initialize();
        return true;
      } catch {
        return false;
      }
    })();
  }
  return initialization;
}

export async function showDueAd(status: AdStatus): Promise<'impression' | 'failed' | 'unavailable'> {
  if (!status.enabled || status.premium || !status.due || showing) return 'unavailable';
  const mod = getAdsModule();
  if (!mod) return 'unavailable';
  const unit = __DEV__ ? mod.TestIds.INTERSTITIAL : Platform.OS === 'ios' ? status.iosUnitId : status.androidUnitId;
  if (!unit || !(await ready(mod))) return 'failed';
  showing = true;
  return new Promise((resolve) => {
    const ad = mod.InterstitialAd.createForAdRequest(unit);
    let impression = false;
    let done = false;
    const listeners: Array<() => void> = [];
    const finish = (result: 'impression' | 'failed') => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      listeners.forEach((unsubscribe) => unsubscribe());
      showing = false;
      resolve(result);
    };
    const timer = setTimeout(() => finish(impression ? 'impression' : 'failed'), 45_000);
    listeners.push(ad.addAdEventListener(mod.AdEventType.LOADED, () => { void ad.show().catch(() => finish('failed')); }));
    listeners.push(ad.addAdEventListener(mod.AdEventType.IMPRESSION, () => { impression = true; }));
    listeners.push(ad.addAdEventListener(mod.AdEventType.CLOSED, () => finish(impression ? 'impression' : 'failed')));
    listeners.push(ad.addAdEventListener(mod.AdEventType.ERROR, () => finish('failed')));
    ad.load();
  });
}
