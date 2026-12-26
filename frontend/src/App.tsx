import { useTelemetry } from './useTelemetry'
import { useHistory } from './useHistory'
import { useTheme } from './useTheme'
import { Header } from './components/Header'
import { HeroView } from './components/HeroView'
import { DetailsTabs } from './components/DetailsTabs'
import { AttentionPanel, BatteryPanel, EfficiencyPanel, TiltPanel } from './components/SidePanels'

export default function App() {
  const { data, socketOpen, sendCommand, isStale } = useTelemetry()
  const { samples, armedAt, windowS } = useHistory(data)
  const [theme, toggleTheme] = useTheme()
  const panelProps = { data, isStale }

  return (
    <div className="app">
      <Header data={data} socketOpen={socketOpen} armedAt={armedAt} sendCommand={sendCommand} theme={theme} onToggleTheme={toggleTheme} />
      <div className="layout">
        <main className="layout__main">
          <HeroView data={data} samples={samples} isStale={isStale} linkUp={socketOpen && !!data?.link.connected} theme={theme} />
          <DetailsTabs data={data} samples={samples} windowS={windowS} isStale={isStale} />
        </main>
        <aside className="layout__side">
          <AttentionPanel {...panelProps} socketOpen={socketOpen} />
          <TiltPanel {...panelProps} />
          <BatteryPanel {...panelProps} />
          <EfficiencyPanel {...panelProps} />
        </aside>
      </div>
    </div>
  )
}
