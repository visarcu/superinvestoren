'use client'

// Frageleiste mit Vorschlägen, gemeinsam für Depot und Superinvestoren.

import { useState } from 'react'
import Mark from './Mark'

export default function AskLine({ placeholder, label, suggestions, onAsk }: { placeholder: string; label: string; suggestions: string[]; onAsk: (frage: string) => void }) {
  const [text, setText] = useState('')
  const ask = (frage: string) => {
    const question = frage.trim()
    if (!question) return
    onAsk(question)
    setText('')
  }
  return (
    <div className="fai-depot">
      <form className="line" onSubmit={e => { e.preventDefault(); ask(text) }}>
        <Mark size={14} />
        <input value={text} onChange={e => setText(e.target.value)} maxLength={1000} placeholder={placeholder} aria-label={label} />
        <button type="submit" className="send" disabled={!text.trim()} aria-label="Fragen">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 11.5v-9M3 6.3 7 2.4l4 3.9" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
        </button>
      </form>
      <div className="sugs">
        {suggestions.map(s => <button key={s} type="button" onClick={() => ask(s)}>{s}</button>)}
      </div>
    </div>
  )
}
