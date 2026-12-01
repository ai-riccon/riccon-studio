import type { JSX } from 'react'

export default function App(): JSX.Element {
  return (
    <main className="app-shell" aria-label="Riccon Studio">
      <header className="app-shell__header">
        <span className="app-shell__title">Riccon Studio</span>
        <span className="app-shell__subtitle">桌面壳骨架</span>
      </header>
      <section className="app-shell__empty">
        <h1>欢迎使用 Riccon Studio</h1>
        <p>工作空间与会话能力将在后续批次开放。</p>
      </section>
    </main>
  )
}
