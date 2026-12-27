import { AIRCRAFT, PACK_WH } from '../../aircraft'
import { clamp, fmt, outputPct } from '../../format'
import type { Telemetry } from '../../types'
import type { Gauge } from '../Dial'

export type PartId =
  | 'front-left'
  | 'front-right'
  | 'rear'
  | 'elevon-left'
  | 'elevon-right'
  | 'battery'
  | 'controller'
  | 'gps'
  | 'radio'
  | 'pitot'
  | 'camera'
  | 'payload'
  | 'esc'
  | 'receiver'
  | 'tail'

export type Health = 'ok' | 'caution' | 'warning' | 'none'
/** bought = ordered or in hand, report = picked in the team report, open = still to choose */
export type Choice = 'bought' | 'report' | 'open'
export type Vec3 = [number, number, number]

export interface Reading {
  label: string
  value: string
  unit?: string
  /** The message this one comes from, when it is not the part's own */
  from?: string
  /** Drawn as a round gauge instead of a line of text */
  gauge?: Gauge
}

export interface PartInfo {
  id: PartId
  name: string
  /** What the part does, in one plain sentence */
  purpose: string
  /** The actual product, and how settled that choice is */
  product: string
  choice: Choice
  /** Fixed facts from the product page or report */
  specs?: Reading[]
  /** Only shown when looking inside, to keep the outside view uncluttered */
  insideOnly?: boolean
  /** Shown for parts with no message of their own */
  noData?: string
  /** Sits inside the body, so selecting it makes the body see-through */
  internal?: boolean
  /** Marker position on the model, in metres (x right, y up, -z forward) */
  anchor: Vec3
  /** Where the camera flies to when the part is selected */
  view: Vec3
  /** The MAVLink message the readings come from. null = nothing connected yet */
  message: string | null
  /** Show the artificial horizon */
  horizon?: boolean
  read: (d: Telemetry) => Reading[]
  check: (d: Telemetry) => { health: Health; text: string }
}

// Servo readings are what the flight controller asks for. They don't prove the part moved.
const elevonPct = (pwm: number | null | undefined) => (pwm ? clamp((pwm - 1500) / 5, -100, 100) : null)

function motor(index: number, tilts: boolean): Pick<PartInfo, 'message' | 'read' | 'check'> {
  return {
    message: 'SERVO_OUTPUT_RAW',
    read: (d) => [
      { label: 'Output', value: fmt(outputPct(d.servos.motors[index]), 0), unit: '%', gauge: { at: outputPct(d.servos.motors[index]), min: 0, max: 100, step: 20 } },
      { label: 'Signal', value: fmt(d.servos.motors[index], 0), unit: 'µs' },
      { label: 'Tilt', value: tilts ? fmt(d.servos.tilt_deg[index], 0) : 'Fixed', unit: tilts ? '°' : undefined },
    ],
    check: (d) => {
      const pct = outputPct(d.servos.motors[index])
      if (pct === null) return { health: 'none', text: 'No signal' }
      if (!d.armed) return { health: 'ok', text: 'Off, motors disarmed' }
      if (pct > 95) return { health: 'caution', text: 'At full output' }
      return { health: 'ok', text: pct < 2 ? 'Told to stop' : 'Told to run' }
    },
  }
}

function elevon(index: number): Pick<PartInfo, 'message' | 'read' | 'check'> {
  return {
    message: 'SERVO_OUTPUT_RAW',
    read: (d) => [
      { label: 'Travel used', value: fmt(elevonPct(d.servos.elevons[index]), 0), unit: '%', gauge: { at: elevonPct(d.servos.elevons[index]), min: -100, max: 100, step: 50 } },
      { label: 'Signal', value: fmt(d.servos.elevons[index], 0), unit: 'µs' },
      { label: 'Roll', value: fmt(d.attitude.roll), unit: '°', from: 'ATTITUDE' },
    ],
    check: (d) => {
      const pct = elevonPct(d.servos.elevons[index])
      if (pct === null) return { health: 'none', text: 'No signal' }
      return Math.abs(pct) > 95 ? { health: 'caution', text: 'Told to move to its limit' } : { health: 'ok', text: 'Getting a signal' }
    },
  }
}

export const PARTS: PartInfo[] = [
  {
    id: 'front-left',
    name: 'Front left rotor',
    purpose: 'Lifts in hover, then tilts forward to pull the aircraft along.',
    product: 'BG-F5322 motor, 18 inch prop',
    choice: 'report',
    specs: [
      { label: 'Motor size', value: '63 × 51.4', unit: 'mm' },
      { label: 'Motor weight', value: '496', unit: 'g' },
    ],
    anchor: [-0.4, 0.06, -0.17],
    view: [-0.95, 0.45, -0.8],
    ...motor(0, true),
  },
  {
    id: 'front-right',
    name: 'Front right rotor',
    purpose: 'Lifts in hover, then tilts forward to pull the aircraft along.',
    product: 'BG-F5322 motor, 18 inch prop',
    choice: 'report',
    specs: [
      { label: 'Motor size', value: '63 × 51.4', unit: 'mm' },
      { label: 'Motor weight', value: '496', unit: 'g' },
    ],
    anchor: [0.4, 0.06, -0.17],
    view: [0.95, 0.45, -0.8],
    ...motor(1, true),
  },
  {
    id: 'rear',
    name: 'Rear rotor',
    purpose: 'Holds the tail up in hover and stops in forward flight.',
    product: 'BG-F2810 motor, 7 inch prop',
    choice: 'report',
    specs: [
      { label: 'Motor size', value: '33.2 × 23', unit: 'mm' },
      { label: 'Motor weight', value: '65', unit: 'g' },
    ],
    anchor: [0, 0.105, 0.42],
    view: [0.55, 0.42, 1.0],
    ...motor(2, false),
  },
  {
    id: 'elevon-left',
    name: 'Left elevon',
    purpose: 'Wing flap that steers roll and pitch in forward flight.',
    product: 'Servo',
    choice: 'open',
    anchor: [-0.575, 0.085, 0.15],
    view: [-0.95, 0.55, 0.85],
    ...elevon(0),
  },
  {
    id: 'elevon-right',
    name: 'Right elevon',
    purpose: 'Wing flap that steers roll and pitch in forward flight.',
    product: 'Servo',
    choice: 'open',
    anchor: [0.575, 0.085, 0.15],
    view: [0.95, 0.55, 0.85],
    ...elevon(1),
  },
  {
    id: 'battery',
    name: 'Battery',
    purpose: 'Powers the motors and all the electronics.',
    product: '12S LiPo, shown as two 6S packs',
    choice: 'open',
    internal: true,
    anchor: [0, 0.012, -0.16],
    view: [0.3, 0.26, -0.34],
    message: 'SYS_STATUS',
    read: (d) => {
      const { voltage, current, remaining } = d.battery
      return [
        { label: 'Charge', value: fmt(remaining, 0), unit: '%', gauge: { at: remaining, min: 0, max: 100, step: 20, low: AIRCRAFT.reservePct } },
        { label: 'Voltage', value: fmt(voltage), unit: 'V' },
        { label: 'Current', value: fmt(current), unit: 'A' },
        { label: 'Used', value: fmt(remaining === null ? null : ((100 - remaining) / 100) * PACK_WH, 0), unit: 'Wh' },
      ]
    },
    check: ({ battery: { remaining: r } }) => {
      if (r === null) return { health: 'none', text: 'No reading' }
      if (r < AIRCRAFT.reservePct) return { health: 'warning', text: 'Below landing reserve' }
      if (r < AIRCRAFT.reservePct + 10) return { health: 'caution', text: 'Getting low' }
      return { health: 'ok', text: 'Above landing reserve' }
    },
  },
  {
    id: 'controller',
    name: 'Flight controller',
    purpose: 'Runs the firmware that keeps the aircraft stable.',
    product: 'Our STM32G474 board',
    choice: 'report',
    specs: [{ label: 'Processor', value: '170', unit: 'MHz' }],
    internal: true,
    anchor: [0, -0.016, 0.066],
    view: [-0.07, 0.095, 0.145],
    message: 'ATTITUDE',
    horizon: true,
    read: (d) => [
      { label: 'Mode', value: d.mode ?? '–' },
      { label: 'Roll', value: fmt(d.attitude.roll), unit: '°' },
      { label: 'Pitch', value: fmt(d.attitude.pitch), unit: '°' },
      { label: 'Motors', value: d.armed ? 'Armed' : 'Disarmed' },
    ],
    check: ({ attitude: a }) =>
      a.roll === null || a.pitch === null ? { health: 'warning', text: 'No attitude data' } : { health: 'ok', text: 'Responding' },
  },
  {
    id: 'gps',
    name: 'GPS',
    purpose: 'Finds the aircraft on the map and guides it home.',
    product: 'GPS module',
    choice: 'open',
    anchor: [0, 0.115, 0.245],
    view: [0.45, 0.5, 0.85],
    message: 'GLOBAL_POSITION_INT',
    read: (d) => [
      { label: 'Latitude', value: fmt(d.position.lat, 5), unit: '°' },
      { label: 'Longitude', value: fmt(d.position.lon, 5), unit: '°' },
      { label: 'Height', value: fmt(d.position.relative_alt), unit: 'm' },
      { label: 'Ground speed', value: fmt(d.hud.groundspeed), unit: 'm/s', from: 'VFR_HUD' },
    ],
    check: ({ position: p }) =>
      p.lat === null
        ? { health: 'caution', text: 'No position fix' }
        : { health: 'ok', text: 'Position known' },
  },
  {
    id: 'radio',
    name: 'Telemetry radio',
    purpose: 'Sends this data to the ground and brings commands back.',
    product: 'Holybro SiK V3, 915 MHz',
    choice: 'bought',
    specs: [{ label: 'Size', value: '53 × 28 × 10.7', unit: 'mm' }],
    internal: true,
    anchor: [0.006, -0.006, 0.2],
    view: [0.13, 0.13, 0.27],
    message: 'RADIO_STATUS',
    read: (d) => [
      { label: 'Signal here', value: fmt(d.radio.rssi, 0), gauge: { at: d.radio.rssi, min: 0, max: 250, step: 50, low: AIRCRAFT.weakRssi } },
      { label: 'At aircraft', value: fmt(d.radio.remrssi, 0) },
      { label: 'Noise', value: fmt(d.radio.noise, 0) },
      { label: 'Errors', value: fmt(d.radio.rxerrors, 0) },
    ],
    check: ({ radio: { rssi } }) => {
      if (rssi === null) return { health: 'none', text: 'No reading' }
      return rssi < AIRCRAFT.weakRssi ? { health: 'caution', text: 'Weak signal' } : { health: 'ok', text: 'Good signal' }
    },
  },
  {
    id: 'pitot',
    name: 'Airspeed sensor',
    purpose: 'Measures speed through the air, which keeps the wing flying.',
    product: 'Pitot tube',
    choice: 'open',
    anchor: [0, -0.012, -0.56],
    view: [0.45, 0.2, -1.15],
    message: 'VFR_HUD',
    read: (d) => [
      { label: 'Airspeed', value: fmt(d.hud.airspeed), unit: 'm/s', gauge: { at: d.hud.airspeed, min: 0, max: 30, step: 5, mark: AIRCRAFT.cruiseSpeed } },
      { label: 'Cruise', value: fmt(AIRCRAFT.cruiseSpeed, 0), unit: 'm/s' },
      { label: 'Climb', value: fmt(d.hud.climb), unit: 'm/s' },
    ],
    check: (d) => (d.hud.airspeed === null ? { health: 'none', text: 'No reading' } : { health: 'ok', text: 'Reading' }),
  },
  {
    id: 'camera',
    name: 'Gimbal camera',
    purpose: 'Will stream video through the Raspberry Pi over WiFi.',
    product: 'Camera with Raspberry Pi',
    choice: 'open',
    anchor: [0, -0.135, -0.31],
    view: [-0.42, -0.04, -0.95],
    message: null,
    read: () => [],
    check: () => ({ health: 'none', text: 'Not connected yet' }),
  },
  {
    id: 'payload',
    name: 'Payload sensors',
    purpose: 'Measures the air and the distance to the ground.',
    product: 'Removable module',
    choice: 'open',
    specs: [{ label: 'Weight limit', value: '700', unit: 'g' }],
    anchor: [0, -0.122, -0.01],
    view: [0.3, -0.2, 0.95],
    message: 'NAMED_VALUE_FLOAT',
    read: (d) => [
      { label: 'Temperature', value: fmt(d.payload.temp_c), unit: '°C', from: 'payload.temp_c' },
      { label: 'Humidity', value: fmt(d.payload.humidity, 0), unit: '%', from: 'payload.humidity' },
      { label: 'Rangefinder', value: fmt(d.payload.lidar_m), unit: 'm', from: 'payload.lidar_m' },
    ],
    check: (d) =>
      Object.keys(d.payload).length === 0 ? { health: 'none', text: 'No readings yet' } : { health: 'ok', text: 'Sending' },
  },
  {
    id: 'esc',
    name: 'Speed controller',
    purpose: 'Turns battery power into the exact speed each motor needs.',
    product: '4-in-1 ESC, 12S 70 A',
    choice: 'open',
    specs: [{ label: 'Size', value: '43 × 45.5 × 6.5', unit: 'mm' }],
    internal: true,
    insideOnly: true,
    anchor: [0.02, -0.032, 0.066],
    view: [0.12, 0.05, 0.165],
    message: null,
    noData: 'Sends no data',
    read: () => [],
    check: () => ({ health: 'none', text: '' }),
  },
  {
    id: 'receiver',
    name: 'Control receiver',
    purpose: 'Hears the pilot’s RadioMaster Pocket and passes on the sticks.',
    product: 'RadioMaster XR1, ELRS 2.4 GHz',
    choice: 'bought',
    specs: [
      { label: 'Size', value: '20 × 13 × 3', unit: 'mm' },
      { label: 'Weight', value: '1.0', unit: 'g' },
    ],
    internal: true,
    insideOnly: true,
    anchor: [-0.022, -0.014, 0.125],
    view: [-0.06, 0.055, 0.18],
    message: null,
    noData: 'Talks to the pilot, not to this screen',
    read: () => [],
    check: () => ({ health: 'none', text: '' }),
  },
  {
    id: 'tail',
    name: 'V tail',
    purpose: 'Keeps the nose steady. A V shape stays clear of the rear rotor’s wash.',
    product: 'Foam over a carbon frame',
    choice: 'report',
    anchor: [0.15, 0.17, 0.64],
    view: [0.7, 0.5, 1.45],
    message: null,
    noData: 'No sensors here',
    read: () => [],
    check: () => ({ health: 'none', text: '' }),
  },
]

/** Health of one part, taking a lost link and old data into account. */
export function partHealth(
  part: PartInfo,
  data: Telemetry | null,
  isStale: (m: string) => boolean,
): { health: Health; text: string; live: boolean } {
  if (part.noData) return { health: 'none', text: part.noData, live: false }
  if (part.message === null) return { ...part.check(data as Telemetry), live: false }
  if (!data || data.ages[part.message] === undefined) return { health: 'none', text: 'No data yet', live: false }
  if (isStale(part.message)) return { health: 'caution', text: 'Stopped updating', live: false }
  return { ...part.check(data), live: true }
}
