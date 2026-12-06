import { useCallback, useEffect, useRef, useState } from 'react'
import type { CommandName, Telemetry } from './types'

/**
 * One WebSocket to the backend for the whole app.
 * Reconnects automatically if the backend restarts.
 */
export function useTelemetry() {
  const [data, setData] = useState<Telemetry | null>(null)
  const [socketOpen, setSocketOpen] = useState(false)
  const wsRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    let closed = false
    let retry: ReturnType<typeof setTimeout> | undefined

    const connect = () => {
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
      const ws = new WebSocket(`${scheme}://${location.host}/ws`)
      wsRef.current = ws

      ws.onopen = () => setSocketOpen(true)
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data)
        if (msg.type === 'state') setData(msg as Telemetry)
      }
      ws.onclose = () => {
        setSocketOpen(false)
        if (!closed) retry = setTimeout(connect, 1500)
      }
    }

    connect()
    return () => {
      closed = true
      clearTimeout(retry)
      wsRef.current?.close()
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
      return age === undefined || age > data.link.stale_after
    },
    [data],
  )

  return { data, socketOpen, sendCommand, isStale }
}
