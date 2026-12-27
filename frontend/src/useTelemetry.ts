import { useCallback, useEffect, useRef, useState } from 'react'
import type { CommandName, Telemetry } from './types'

const SILENT_MS = 2000 // the backend sends 10 times a second, so this long without data means trouble
const CONNECT_MS = 8000
const RETRY_MS = 1500
/** Sent once a second or less, so one lost packet must not make them look stopped */
const isSlow = (name: string) => /^(HEARTBEAT|RADIO_STATUS|NAMED_VALUE_FLOAT|payload\..*)$/.test(name)
const SLOW_FACTOR = 2.5

/** The last snapshot with its ages moved on, so old readings are marked old when nothing new comes in. */
function aged(last: Telemetry, seconds: number): Telemetry {
  const ages = Object.fromEntries(Object.entries(last.ages).map(([name, age]) => [name, age + seconds]))
  const { silent_for } = last.link
  return { ...last, ages, link: { ...last.link, silent_for: silent_for === null ? null : silent_for + seconds } }
}

/**
 * One WebSocket to the backend for the whole app.
 * Reconnects by itself if the backend restarts, hangs, or the network drops without saying so.
 */
export function useTelemetry() {
  const [data, setData] = useState<Telemetry | null>(null)
  /** True while snapshots are really arriving, not just while the socket is open */
  const [online, setOnline] = useState(false)
  const wsRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined
    let last: Telemetry | null = null
    let lastAt = 0
    let quietSince = 0

    const drop = () => {
      const ws = wsRef.current
      wsRef.current = null
      if (!ws) return
      ws.onopen = ws.onmessage = ws.onclose = null
      ws.close()
    }

    const connect = () => {
      drop()
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
      const ws = new WebSocket(`${scheme}://${location.host}/ws`)
      wsRef.current = ws
      quietSince = performance.now()
      ws.onopen = () => (quietSince = performance.now())
      ws.onmessage = (event) => {
        let msg: { type?: string }
        try {
          msg = JSON.parse(event.data)
        } catch {
          return // unreadable. If they all are, the watchdog below reports it
        }
        if (msg.type !== 'state') return
        last = msg as Telemetry
        lastAt = quietSince = performance.now()
        setData(last)
        setOnline(true)
      }
      ws.onclose = () => {
        wsRef.current = null
        setOnline(false)
        retry = setTimeout(connect, RETRY_MS)
      }
    }

    const watchdog = setInterval(() => {
      const now = performance.now()
      const ws = wsRef.current
      if (ws && now - quietSince > (ws.readyState === WebSocket.CONNECTING ? CONNECT_MS : SILENT_MS)) {
        setOnline(false)
        connect()
      }
      if (last && now - lastAt > 1000) setData(aged(last, (now - lastAt) / 1000))
    }, 500)

    connect()
    return () => {
      clearInterval(watchdog)
      clearTimeout(retry)
      drop()
    }
  }, [])

  const sendCommand = useCallback((name: CommandName) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'command', name }))
    }
  }, [])

  /** True when a MAVLink message type hasn't arrived recently (or ever). */
  const isStale = useCallback(
    (messageType: string) => {
      if (!data) return true
      const age = data.ages[messageType]
      return age === undefined || age > data.link.stale_after * (isSlow(messageType) ? SLOW_FACTOR : 1)
    },
    [data],
  )

  return { data, online, sendCommand, isStale }
}
