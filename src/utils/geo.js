/** Distance in metres between two WGS84 points (haversine). */
export function haversineMeters(a, b) {
  const valid = (point) => point &&
    Number.isFinite(point.latitude) && Number.isFinite(point.longitude);
  if (!valid(a) || !valid(b)) return 0;
  const toRad = (degrees) => (degrees * Math.PI) / 180;
  const latitude1 = toRad(a.latitude);
  const latitude2 = toRad(b.latitude);
  const deltaLatitude = latitude2 - latitude1;
  const deltaLongitude = toRad(b.longitude - a.longitude);

  const h =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(deltaLongitude / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))));
}
