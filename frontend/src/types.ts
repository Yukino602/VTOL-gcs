// Shape of the snapshot the backend pushes over /ws (see backend/telemetry.py).
// null means "not received yet".

export type Level = 'info' | 'caution' | 'warning'

export interface Telemetry {
  type: 'state'
  time: number
  link: {
    connection: string
    connected: boolean
    heartbeat_age: number | null
    stale_after: number
    recording: string | null
  }
  /** Seconds since each MAVLink message type last arrived */
  ages: Record<string, number>
  armed: boolean
  mode: string | null
  attitude: { roll: number | null; pitch: number | null; yaw: number | null }
  hud: {
    airspeed: number | null
    groundspeed: number | null
    alt: number | null
    climb: number | null
    heading: number | null
    throttle: number | null
  }
  position: { lat: number | null; lon: number | null; relative_alt: number | null }
  battery: { voltage: number | null; current: number | null; remaining: number | null }
  servos: { motors: (number | null)[]; tilt_deg: number | null; elevons: (number | null)[] }
  radio: { rssi: number | null; remrssi: number | null; noise: number | null; rxerrors: number | null }
  payload: Record<string, number>
  messages: { time: number; level: Level; text: string }[]
}

export type CommandName = 'arm' | 'disarm' | 'force_disarm' | 'land' | 'rtl'
