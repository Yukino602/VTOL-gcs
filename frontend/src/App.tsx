import { useTelemetry } from './useTelemetry'
import { useHistory } from './useHistory'
import { useTheme } from './useTheme'
import { Header } from './components/Header'
import { HeroView } from './components/HeroView'
import { DetailsTabs } from './components/DetailsTabs'
import { AttentionPanel, BatteryPanel, EfficiencyPanel, TiltPanel } from './components/SidePanels'

export default function App() {
  const { data, online, sendCommand, isStale } = useTelemetry()
  const { samples, track, windowS } = useHistory(data, isStale)
  const [theme, toggleTheme] = useTheme()
  const panelProps = { data, isStale }

  return (
    <div className="app">
      <Header data={data} online={online} sendCommand={sendCommand} theme={theme} onToggleTheme={toggleTheme} />
      <div className="layout">
        <main className="layout__main">
          <HeroView data={data} track={track} isStale={isStale} linkUp={online && !!data?.link.connected} theme={theme} />
          <DetailsTabs data={data} samples={samples} windowS={windowS} isStale={isStale} />
        </main>
        <aside className="layout__side">
          <AttentionPanel {...panelProps} online={online} />
          <TiltPanel {...panelProps} />
          <BatteryPanel {...panelProps} />
          <EfficiencyPanel {...panelProps} />
        </aside>
      </div>
    </div>
  )
}
