import type { ReactNode } from 'react'

export function NotesPane(): ReactNode {
  return (
    <section className="pane notes-pane" aria-label="Samsung Notes">
      <div className="pane-head">
        <div>
          <div className="eyebrow">Samsung Notes · локальные заметки</div>
          <h1 className="pane-title">Samsung</h1>
        </div>
      </div>
      <div className="notes-card">
        <div className="eyebrow">Вторая волна</div>
        <h2>Чтение заметок Samsung Notes</h2>
        <p>
          База Samsung Notes найдена на этом ПК. Модуль появится во второй волне: просмотр и поиск
          по тексту заметок в режиме «только чтение», без записи в базу Samsung Notes.
        </p>
        <p>
          <code>%LOCALAPPDATA%\Packages\SAMSUNGELECTRONICSCoLtd.SamsungNotes_*\LocalState\Storage.sqlite</code>
        </p>
      </div>
    </section>
  )
}
