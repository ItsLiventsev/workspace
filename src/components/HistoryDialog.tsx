import { useEffect, useState } from 'preact/hooks';
import { deleteSnapshot, snapshotsFor, type Snapshot } from '../core/snapshots';

export interface HistoryDialogProps {
  open: boolean;
  fileName?: string;
  onClose: () => void;
  onRestore: (snap: Snapshot) => void;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function HistoryDialog({ open, fileName, onClose, onRestore }: HistoryDialogProps) {
  const [items, setItems] = useState<Snapshot[]>([]);

  useEffect(() => {
    if (open && fileName) setItems(snapshotsFor(fileName));
    else setItems([]);
  }, [open, fileName]);

  if (!open) return null;

  const refresh = () => {
    if (fileName) setItems(snapshotsFor(fileName));
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div class="search" onMouseDown={(e) => e.stopPropagation()}>
        <div class="history__head">
          <strong>История версий</strong>
          <button type="button" class="editor__link" onClick={onClose}>
            Закрыть
          </button>
        </div>
        <p class="search__hint">
          Автоснапшоты: не чаще раза в 15 минут, хранится до 5 последних версий.
        </p>
        {items.length === 0 ? (
          <p class="search__empty">Снапшотов пока нет — они появятся при редактировании.</p>
        ) : (
          <ul class="search__results">
            {items.map((s) => (
              <li key={s.id} class="history__item">
                <div class="history__meta">
                  <span class="history__time">{fmtTime(s.time)}</span>
                  <span class="history__preview">{(s.md.split('\n').find((l) => l.trim()) ?? '').slice(0, 70)}</span>
                </div>
                <div class="history__actions">
                  <button
                    type="button"
                    class="sketch__btn"
                    onClick={() => {
                      onRestore(s);
                      onClose();
                    }}
                  >
                    Восстановить
                  </button>
                  <button
                    type="button"
                    class="sketch__btn"
                    onClick={() => {
                      deleteSnapshot(s.id);
                      refresh();
                    }}
                  >
                    Удалить
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
