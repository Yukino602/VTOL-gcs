import { useTelemetry } from './useTelemetry'
import { StatusBar } from './components/StatusBar'
import {
  BatteryCard,
  FlightCard,
  LinkCard,
  MessagesCard,
  PayloadCard,
  PositionCard,
  TiltCard,
} from './components/Cards'

export default function App() {
  const { data, socketOpen, sendCommand, isStale } = useTelemetry()
  const cardProps = { data, isStale }

  return (
    <div className="app">
      <StatusBar data={data} socketOpen={socketOpen} sendCommand={sendCommand} />
      <main className="grid">
        <div className="video-placeholder">
          <span>Live video</span>
          <small>Arrives later from the Raspberry Pi over WiFi</small>
        </div>
        <FlightCard {...cardProps} />
        <BatteryCard {...cardProps} />
        <TiltCard {...cardProps} />
        <PositionCard {...cardProps} />
        <PayloadCard {...cardProps} />
        <LinkCard {...cardProps} />
        <MessagesCard data={data} />
      </main>
    </div>
  )
}
