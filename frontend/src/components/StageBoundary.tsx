import { Component, type ReactNode } from 'react'

/** If the 3D view can't load or draw, the rest of the ground station must keep working. */
export class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="stage">
        <p className="stage__failed">
          The 3D view can’t run on this computer. Use Camera or Map above. All readings and commands still work.
        </p>
      </div>
    )
  }
}
