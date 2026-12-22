export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Computes distance-based travel minutes for urban Indian delivery traffic.
 * Minimum 5 minutes, roughly ~3.2 min/km plus 3 min pickup buffer, capped at 45 min.
 */
export function travelMinutes(distanceKm: number): number {
  return Math.min(45, Math.max(5, Math.round(distanceKm * 3.2 + 3)));
}

/**
 * Delivery ETA = prep_minutes + travel time from restaurant lat/lng to user address.
 */
export function calculateEtaMinutes(prepMinutes: number, distanceKm: number): number {
  return Math.round(prepMinutes + travelMinutes(distanceKm));
}
