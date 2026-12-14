import { useState, useRef, useEffect } from 'react'
import { SORT_MODES } from '../utils/sortItems'

// 검색창 오른쪽 끝의 정렬 버튼. 누르면 정렬 기준 메뉴가 열린다.
const DIRS = [{ id: 'asc', label: '오름차순' }, { id: 'desc', label: '내림차순' }]

export default function SortMenu({ value, onChange, dir, onDirChange, countable }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const modes = SORT_MODES.filter(m => !m.classOnly || countable)
  const current = modes.find(m => m.id === value) ?? modes[0]
  const dirLabel = DIRS.find(d => d.id === dir)?.label

  useEffect(() => {
    if (!open) return
    const down = e => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true) }
  }, [open])

  return (
    <div className="sort-menu" ref={ref}>
      <button type="button" className={`sort-btn${current.id !== 'name' || dir !== 'asc' ? ' is-set' : ''}`} onClick={() => setOpen(o => !o)}
              title={`정렬: ${current.label} · ${dirLabel}`} aria-label={`정렬: ${current.label} · ${dirLabel}`} aria-haspopup="menu" aria-expanded={open}>
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M5 13V3 M2.5 5.5L5 3l2.5 2.5 M11 3v10 M8.5 10.5L11 13l2.5-2.5" />
        </svg>
      </button>
      {open && (
        <div className="sort-pop" role="menu">
          {modes.map(m => (
            <button key={m.id} type="button" role="menuitemradio" aria-checked={m.id === current.id}
                    className={`sort-item${m.id === current.id ? ' is-on' : ''}`}
                    onClick={() => { onChange(m.id); setOpen(false) }}>
              <span className="sort-check">{m.id === current.id ? '✓' : ''}</span>{m.label}
            </button>
          ))}
          <div className="sort-sep" role="separator" />
          {DIRS.map(d => (
            <button key={d.id} type="button" role="menuitemradio" aria-checked={d.id === dir}
                    className={`sort-item${d.id === dir ? ' is-on' : ''}`}
                    onClick={() => { onDirChange(d.id); setOpen(false) }}>
              <span className="sort-check">{d.id === dir ? '✓' : ''}</span>{d.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
