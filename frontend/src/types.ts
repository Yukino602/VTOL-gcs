// Shape of the snapshot the backend pushes over /ws (see backend/telemetry.py).
// null means "not received yet".

export type Level = 'info' | 'caution' | 'warning'

export interface Telemetry {
  type: 'state'
  time: number
  link: {
    connection: string
    connected: boolean
    /** Seconds since anything arrived from the aircraft */
    silent_for: number | null
    stale_after: number
    recording: string | null
  }
  /** Seconds since each MAVLink message type last arrived */
  ages: Record<string, number>
  armed: boolean
  /** Unix time of arming. null if disarmed, or if the backend started after arming */
  armed_at: number | null
  /** Take-off point. from_takeoff is false when we only know where the aircraft was first seen */
  home: { lat: number; lon: number; from_takeoff: boolean } | null
  mode: string | null
  attitude: { roll: number | null; pitch: number | null; yaw: number | null }
  hud: {
    airspeed: number | null
    groundspeed: number | null
    climb: number | null
    heading: number | null
    throttle: number | null
  }
  /** relative_alt is metres above the take-off point. lat and lon are null without a GPS fix */
  position: { lat: number | null; lon: number | null; relative_alt: number | null }
  battery: { voltage: number | null; current: number | null; remaining: number | null }
  servos: { motors: (number | null)[]; /** left, right */ tilt_deg: (number | null)[]; elevons: (number | null)[] }
  radio: { rssi: number | null; remrssi: number | null; noise: number | null; rxerrors: number | null }
  payload: Record<string, number | null>
  /** The last command and how it went */
  command: { name: CommandName; status: 'sending' | 'accepted' | 'denied' | 'no_reply' | 'failed'; time: number } | null
  messages: { time: number; level: Level; text: string }[]
}

export type CommandName = 'arm' | 'disarm' | 'force_disarm' | 'land' | 'rtl'
