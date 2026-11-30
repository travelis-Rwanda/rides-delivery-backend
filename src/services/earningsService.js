import { kigaliMidnight, kigaliWeekStart } from '../utils/time.js';
import store from '../db/repository.js';

const roundOneDecimal = (value) => Math.round(value * 10) / 10;

export function createEarningsService(deps = {}) {
  const db = deps.store || store;

  async function summary(driverId) {
    const trips = await db.listDriverTrips(driverId);
    const completed = trips.filter((trip) => trip.status === 'completed');
    const now = deps.now ? deps.now() : new Date();
    const todayStart = kigaliMidnight(now).getTime();
    const weekStart = kigaliWeekStart(now).getTime();
    const earnings = (trip) => trip.driverFare + trip.tip;

    const ratings = completed.filter((trip) => Number.isInteger(trip.ratingStars));
    const ratedCount = ratings.length;
    const averageRating = ratedCount
      ? roundOneDecimal(ratings.reduce((sum, trip) => sum + trip.ratingStars, 0) / ratedCount)
      : 0;

    return {
      today: completed
        .filter((trip) => Date.parse(trip.completedAt || trip.createdAt) >= todayStart)
        .reduce((sum, trip) => sum + earnings(trip), 0),
      thisWeek: completed
        .filter((trip) => Date.parse(trip.completedAt || trip.createdAt) >= weekStart)
        .reduce((sum, trip) => sum + earnings(trip), 0),
      allTime: completed.reduce((sum, trip) => sum + earnings(trip), 0),
      deliveries: completed.length,
      averageRating,
      ratingCount: ratedCount,
    };
  }

  async function history(driverId, limit = 10) {
    const parsed = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 10;
    const trips = await db.listDriverTrips(driverId);
    return trips
      .filter((trip) => trip.status === 'completed')
      .sort((a, b) => Date.parse(b.completedAt || b.createdAt) - Date.parse(a.completedAt || a.createdAt))
      .slice(0, parsed)
      .map((trip) => ({
        requestId: trip.requestId,
        date: (trip.completedAt || trip.createdAt).toISOString?.() || trip.completedAt || trip.createdAt,
        destination: trip.job?.destination || null,
        fare: trip.driverFare,
        tip: trip.tip,
        total: trip.driverFare + trip.tip,
      }));
  }

  return { summary, history };
}

const earningsService = createEarningsService();
export default earningsService;
