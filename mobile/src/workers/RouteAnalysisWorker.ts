import { calculateGPSDeadhead, Coordinates } from '../api/googleMapsConnector';
import { getRouteEstimate, getWeatherAt, WeatherSummary } from '../api/aiProviders';

export interface RouteAnalysisResult {
  deadheadMiles: number;
  deadheadPercentage: number;
  estimatedTripHours: number;
  hosCompliant: boolean;
  rejected: boolean;
  rejectionReason: string | null;
  /** Where the deadhead distance came from: live routing API or GPS estimate. */
  routeSource: 'openrouteservice' | 'gps';
  /** Weather at the pickup point, when an OpenWeather key is configured. */
  pickupWeather: WeatherSummary | null;
}

export const calculateDeadhead = async (
  currentLocation: Coordinates,
  pickupLocation: Coordinates,
  totalMiles: number,
): Promise<RouteAnalysisResult> => {
  if (!Number.isFinite(totalMiles) || totalMiles <= 0) {
    throw new Error('Total trip miles must be a positive number.');
  }

  // Prefer a real road distance from OpenRouteService when the driver has
  // configured a key; fall back to the GPS estimate otherwise.
  let deadheadMiles: number;
  let routeSource: RouteAnalysisResult['routeSource'] = 'gps';
  const route = await getRouteEstimate(currentLocation, pickupLocation);
  if (route && route.distanceKm > 0) {
    deadheadMiles = route.distanceKm * 0.621371;
    routeSource = 'openrouteservice';
  } else {
    deadheadMiles = await calculateGPSDeadhead(currentLocation, pickupLocation);
  }

  const pickupWeather = await getWeatherAt(pickupLocation.latitude, pickupLocation.longitude);
  const deadheadPercentage = Number(((deadheadMiles / totalMiles) * 100).toFixed(2));
  const estimatedTripHours = Number(((deadheadMiles + totalMiles) / 55).toFixed(2));
  const hosCompliant = estimatedTripHours <= 11;
  const rejected = deadheadPercentage > 15 || !hosCompliant;

  return {
    deadheadMiles: Number(deadheadMiles.toFixed(2)),
    deadheadPercentage,
    estimatedTripHours,
    hosCompliant,
    rejected,
    rejectionReason: deadheadPercentage > 15
      ? 'Deadhead exceeds 15% of total trip distance.'
      : !hosCompliant
        ? 'Projected trip would violate HOS drive-time limits.'
        : null,
    routeSource,
    pickupWeather,
  };
};
