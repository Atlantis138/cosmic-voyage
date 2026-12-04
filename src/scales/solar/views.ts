// Views of the solar system and of the solar neighbourhood. The planets move, so these are computed when they are
// chosen: each returns the anchor-relative ViewSpec for the current simulation time.
import { Vector3 } from 'three';
import { eclipticToFrame } from '../../engine/core/frames';
import { AU, D2R } from '../../engine/core/units';
import type { ViewSpec } from '../../engine/nav/navigator';
import type { SolarModule } from './solar';

const ECL_N = () => eclipticToFrame(0, 0, 1).normalize();
const arr = (v: Vector3) => v.toArray() as [number, number, number];

/** a direction in ecliptic longitude / latitude (degrees) -> frame axes */
function eclDir(lon: number, lat: number): Vector3 {
  const l = lon * D2R;
  const b = lat * D2R;
  return eclipticToFrame(Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)).normalize();
}

/** ecliptic longitude (deg) of a body seen from the Sun */
function lonOf(solar: SolarModule, id: string): number {
  const p = solar.bodies.get(id)!.pos;
  const n = ECL_N();
  const x = eclipticToFrame(1, 0, 0);
  const y = eclipticToFrame(0, 1, 0);
  const q = p.clone().sub(n.multiplyScalar(p.dot(n)));
  return Math.atan2(q.dot(y), q.dot(x)) / D2R;
}

/** look at a body from its day side, a little off the Sun line and above its orbit */
function bodyView(solar: SolarModule, id: string, dist: number, dLon = 40, lat = 18): ViewSpec {
  const lon = lonOf(solar, id) + 180 + dLon;
  return { anchor: id, target: [0, 0, 0], cam: arr(eclDir(lon, lat).multiplyScalar(dist)), follow: true, up: arr(ECL_N()) };
}

function sunView(dist: number, lon: number, lat: number): ViewSpec {
  return { anchor: 'sun', target: [0, 0, 0], cam: arr(eclDir(lon, lat).multiplyScalar(dist)), up: arr(ECL_N()) };
}

export function solarViewSpecs(solar: SolarModule): Record<string, () => ViewSpec> {
  const earthLon = () => lonOf(solar, 'earth');
  return {
    earth: () => bodyView(solar, 'earth', solar.viewRadius('earth') * 4.2, 35, 12),
    moonsys: () => bodyView(solar, 'earth', solar.viewMoonDist('moon') * 2.6, 60, 28),
    inner: () => sunView(3.4 * AU, earthLon() - 70, 38),
    jupiter: () => bodyView(solar, 'jupiter', solar.viewMoonDist('callisto') * 2.4, 30, 22),
    saturn: () => {
      // from 32 degrees above the ring plane, on the side towards the Sun and a little off it
      const b = solar.bodies.get('saturn')!;
      const pole = b.pole.clone().normalize();
      const toSun = b.pos.clone().negate().normalize();
      const q = toSun.sub(pole.clone().multiplyScalar(toSun.dot(pole))).normalize();
      const q2 = q
        .clone()
        .multiplyScalar(Math.cos(40 * D2R))
        .add(new Vector3().crossVectors(pole, q).multiplyScalar(Math.sin(40 * D2R)));
      const sgn = pole.dot(ECL_N()) >= 0 ? 1 : -1;
      const dir = q2.multiplyScalar(Math.cos(32 * D2R)).add(pole.multiplyScalar(sgn * Math.sin(32 * D2R)));
      return {
        anchor: 'saturn',
        target: [0, 0, 0],
        cam: arr(dir.multiplyScalar(solar.viewRadius('saturn') * 9)),
        follow: true,
        up: arr(ECL_N()),
      };
    },
    outer: () => sunView(75 * AU, earthLon() - 70, 42),
    kuiper: () => sunView(190 * AU, earthLon() - 70, 32),
    // the heliosphere seen from the side of its nose (the interstellar wind comes from ecliptic longitude ~255)
    helio: () => sunView(720 * AU, 345, 28),
    hills: () => sunView(45000 * AU, 300, 35),
    oort: () => sunView(1.5, 300, 30),
    sky: () => {
      // from beside the Earth, looking along the Milky Way into the night side: towards Sagittarius (the Galactic
      // centre, +x from the Sun) when the Sun is on the other side, else towards the anticentre (Orion, Taurus)
      const R = solar.viewRadius('earth');
      const sunDir = solar.bodies.get('earth')!.pos.clone().negate();
      const look = new Vector3(sunDir.x > 0 ? -1 : 1, 0.18, 0.25).normalize();
      const side = new Vector3().crossVectors(look, new Vector3(0, 1, 0)).normalize();
      const D = 0.5;
      const target = look
        .clone()
        .multiplyScalar(D)
        .add(side.clone().multiplyScalar(R * 6));
      return { anchor: 'earth', target: arr(target), cam: arr(look.multiplyScalar(-D)), fly: true };
    },
  };
}

/** the solar neighbourhood (anchor: the Sun; up: north Galactic pole) */
export function neighbourhoodViewSpecs(): Record<string, () => ViewSpec> {
  const sph = (r: number, polar: number, az: number): [number, number, number] => {
    const p = polar * D2R;
    const a = az * D2R;
    return [r * Math.sin(p) * Math.cos(a), r * Math.cos(p), r * Math.sin(p) * Math.sin(a)];
  };
  return {
    nearby: () => ({ anchor: 'sun', target: [0.3, 0, 0.3], cam: sph(7, 62, 150) }),
    nb100: () => ({ anchor: 'sun', target: [0, 0, 0], cam: sph(560, 58, 205) }),
    // the Sun and the Hyades (l 180, b -22, 47 pc), the Ursa Major group on the other side
    hyades: () => ({ anchor: 'sun', target: [-32, -6, 4], cam: sph(110, 62, 140) }),
    bubble: () => ({ anchor: 'sun', target: [0, 0, 0], cam: sph(1050, 72, 215) }),
    // the Radcliffe Wave runs from Canis Major to Cygnus: seen across its course, a little above the disc
    wave: () => ({ anchor: 'sun', target: [-290, -20, -290], cam: sph(3100, 74, 206) }),
  };
}

export const SOLAR_IDS = ['earth', 'moonsys', 'inner', 'jupiter', 'saturn', 'outer', 'kuiper', 'helio', 'hills', 'oort', 'sky'];
export const NB_IDS = ['nearby', 'hyades', 'nb100', 'bubble', 'wave'];
