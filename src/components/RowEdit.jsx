import { useState } from 'react'

// 지금 보는 언어의 이름을 value로 바꾼 labels 를 만든다. (en 표시는 URI 이름이라 무언어 라벨을 쓴다)
export function relabel(labels, lang, value) {
  const tag = lang && lang !== 'en' ? lang : ''
  return labels.some(l => (l.lang || '') === tag)
    ? labels.map(l => (l.lang || '') === tag ? { ...l, value } : l)
    : [...labels, { value, lang: tag }]
}

// 행 안에서 이름을 바로 고치는 입력칸
export function RenameInput({ initial, onSave, onClose }) {
  const [draft, setDraft] = useState(initial)
  const save = () => { if (draft.trim() && draft !== initial) onSave(draft); onClose() }
  // 버튼을 눌러도 입력칸의 포커스가 빠지지 않게 해서 blur 저장과 겹치지 않게 한다.
  const keep = e => e.preventDefault()
  return (
    <span className="rename-box" onClick={e => e.stopPropagation()}>
      <input
        className="tree-rename" autoFocus value={draft}
        onFocus={e => e.target.select()}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Enter') save()
          else if (e.key === 'Escape') onClose()
        }}
        onBlur={save}
      />
      <button type="button" className="rename-btn rename-btn--ok" title="저장 (Enter)" aria-label="저장"
              onMouseDown={keep} onClick={save}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 6.5l2.5 2.5 4.5-5.5" /></svg>
      </button>
      <button type="button" className="rename-btn" title="취소 (Esc)" aria-label="취소"
              onMouseDown={keep} onClick={onClose}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" /></svg>
      </button>
    </span>
  )
}

// 행에 마우스를 올리면 나오는 ✎ ✕ 버튼
export function RowActions({ onRename, onDelete }) {
  return (
    <span className="tree-actions">
      <button type="button" className="tree-action" title="이름 수정" aria-label="이름 수정"
              onClick={e => { e.stopPropagation(); onRename() }}>✎</button>
      <button type="button" className="tree-action tree-action--danger" title="삭제" aria-label="삭제"
              onClick={e => { e.stopPropagation(); onDelete() }}>✕</button>
    </span>
  )
}

export function ConfirmRow({ name, indent, onConfirm, onCancel }) {
  return (
    <div className="tree-confirm" style={{ paddingLeft: indent }}>
      <span className="tree-confirm-msg">“{name}” 삭제?</span>
      <button type="button" className="tree-confirm-btn tree-confirm-btn--danger" onClick={onConfirm}>삭제</button>
      <button type="button" className="tree-confirm-btn" onClick={onCancel}>취소</button>
    </div>
  )
}

// 편집 모드 행 하나가 쓰는 공통 상태: 이름 수정 중인지, 삭제 확인 중인지
export function useRowEdit({ blocked, onBlocked }) {
  const [renaming, setRenaming]     = useState(false)
  const [confirming, setConfirming] = useState(false)
  return {
    renaming, confirming,
    startRename: () => { if (blocked) onBlocked(); else setRenaming(true) },
    stopRename: () => setRenaming(false),
    askDelete: () => setConfirming(true),
    cancelDelete: () => setConfirming(false),
  }
}
