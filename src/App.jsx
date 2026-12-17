import SwingAnalyzer from './components/SwingAnalyzer'

export default function App() {
  return (
    <main>
      <header>
        <h1>Hot Swing</h1>
        <p className="muted">
          Film one swing from the side with your whole body in frame, then analyze it.
          The video stays on your device.
        </p>
      </header>
      <SwingAnalyzer />
    </main>
  )
}
