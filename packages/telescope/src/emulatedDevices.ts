import { devices } from 'playwright';
import type { CustomDeviceDescriptor } from './types.js';

/** Frozen software layouts with current supported browser identity; no hardware equivalence is claimed. */
export const emulatedDevices: Record<string, CustomDeviceDescriptor> = { ...devices };
const profiles = [
  { name: 'CBT Android lower v1', reference: 'Galaxy S24', width: 360, height: 780, screenHeight: 780, dpr: 3 },
  { name: 'CBT Android flagship v1', reference: 'Galaxy S24', width: 360, height: 780, screenHeight: 780, dpr: 3 },
  { name: 'CBT iPhone lower v1', reference: 'iPhone SE (3rd gen)', width: 375, height: 667, screenHeight: 667, dpr: 2 },
  { name: 'CBT iPhone flagship v1', reference: 'iPhone 17 Pro', width: 402, height: 681, screenHeight: 874, dpr: 3 },
];
for (const profile of profiles) {
  const reference = devices[profile.reference];
  if (!reference) continue;
  emulatedDevices[profile.name] = { ...reference, viewport: { width: profile.width, height: profile.height },
    screen: { width: profile.width, height: profile.screenHeight }, deviceScaleFactor: profile.dpr, isMobile: true, hasTouch: true };
}
