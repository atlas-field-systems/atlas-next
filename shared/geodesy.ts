export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

// Mean Earth radius for local tangent-plane distances (Observation ground areas).
export const MEAN_EARTH_RADIUS_M = 6_371_008.8;

// Sphere radius of Web Mercator (EPSG:3857) for tile, terrain and Operating area math. It is the WGS84
// equatorial radius, not the mean radius above, so the two stay separate.
export const WEB_MERCATOR_RADIUS_M = 6_378_137;
export const WEB_MERCATOR_CIRCUMFERENCE_M = 2 * Math.PI * WEB_MERCATOR_RADIUS_M;

// Latitude where the Web Mercator square ends.
export const mercatorLatitude = Math.atan(Math.sinh(Math.PI)) * RAD_TO_DEG;
