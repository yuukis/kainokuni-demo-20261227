// NOAA の太陽位置計算。方位は真北から時計回り[度]、高度は大気差補正込み[度]
const R = Math.PI / 180;
export function sunPosition(ms, lat, lon) {
  const T = (ms / 86400000 + 2440587.5 - 2451545) / 36525;
  const L = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * R) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * R) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * R) * 0.000289;
  const om = 125.04 - 1934.136 * T;
  const lam = L + C - 0.00569 - 0.00478 * Math.sin(om * R);
  const eps = 23.439291 - T * 0.0130042 + 0.00256 * Math.cos(om * R);
  const dec = Math.asin(Math.sin(eps * R) * Math.sin(lam * R));
  const y = Math.tan(eps * R / 2) ** 2;
  const eq = 4 / R * (y * Math.sin(2 * L * R) - 2 * e * Math.sin(M * R) + 4 * e * y * Math.sin(M * R) * Math.cos(2 * L * R)
    - 0.5 * y * y * Math.sin(4 * L * R) - 1.25 * e * e * Math.sin(2 * M * R));
  const utcMin = (ms / 60000) % 1440;
  const ha = (((utcMin + eq + 4 * lon) / 4 - 180 + 540) % 360 - 180) * R;
  const p = lat * R;
  const el = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(ha)) / R;
  const az = (Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(p) - Math.tan(dec) * Math.cos(p)) / R + 180 + 360) % 360;
  const refr = el > -1 ? 1.02 / Math.tan((el + 10.3 / (el + 5.11)) * R) / 60 : 0;
  return { az, el: el + refr };
}
// 端末のタイムゾーンに依らず JST で扱う
export const jst = (date, min) => Date.parse(date + 'T00:00:00Z') + (min - 540) * 60000;
