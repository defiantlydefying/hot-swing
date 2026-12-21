import SwingAnalyzer from './components/SwingAnalyzer'

export default function App() {
  return (
    <main>
      <header>
        <div className="brand-line"><h1>Hot Swing</h1><span className="build-label">Tennis / motion analysis</span></div>
        <p className="muted">
          See your swing in motion. Your video stays on your device.
        </p>
      </header>
      <SwingAnalyzer />
    </main>
  )
}
