import { useState, useRef, useLayoutEffect, useEffect } from 'react'
import { createPortal } from 'react-dom'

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

// 삭제 확인. 목록을 밀어내지 않도록 행 바로 아래에 떠 있는 작은 창으로 띄운다.
// 행 다음 자리에 높이 0 표시를 두고 그 위치를 기준으로 잡는다. 바깥을 누르거나 Esc, 스크롤하면 닫힌다.
//   choices: [{ label, opts }] — 없으면 '삭제' 하나. onConfirm(opts)
export function ConfirmPop({ name, note, choices, onConfirm, onCancel }) {
  const markRef = useRef(null)
  const popRef  = useRef(null)
  const [pos, setPos] = useState(null)
  const list = choices ?? [{ label: '삭제', opts: undefined }]

  useLayoutEffect(() => {
    const mark = markRef.current, pop = popRef.current
    if (!mark || !pop) return
    const row  = mark.parentElement.getBoundingClientRect()
    const top  = mark.getBoundingClientRect().top
    const h    = pop.offsetHeight
    const w    = Math.min(300, row.width - 16)
    const left = Math.max(8, row.right - w - 8)
    // 아래 공간이 모자라면 행 위로 띄운다
    const rowTop = mark.previousElementSibling?.getBoundingClientRect().top ?? top
    setPos(top + 4 + h > window.innerHeight - 8 ? { top: rowTop - h - 4, left, width: w } : { top: top + 4, left, width: w })
  }, [])

  useEffect(() => {
    const down = e => { if (!popRef.current?.contains(e.target)) onCancel() }
    const key  = e => { if (e.key === 'Escape') onCancel() }
    const scroll = e => { if (!popRef.current?.contains(e.target)) onCancel() }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', onCancel)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', onCancel)
    }
  }, [onCancel])

  return (
    <>
      <span ref={markRef} className="pop-mark" aria-hidden="true" />
      {createPortal(
        <div ref={popRef} className="row-pop" role="alertdialog" aria-label="삭제 확인"
             style={pos ? pos : { visibility: 'hidden', top: 0, left: 0 }}
             onClick={e => e.stopPropagation()}>
          <p className="row-pop-msg">
            “{name}” 삭제할까요?
            {note && <span className="row-pop-note">{note}</span>}
          </p>
          <div className="row-pop-btns">
            {list.map((c, i) => (
              <button key={c.label} type="button" autoFocus={i === 0}
                      className={`tree-confirm-btn ${i === 0 ? 'tree-confirm-btn--danger' : 'tree-confirm-btn--warn'}`}
                      onClick={() => onConfirm(c.opts)}>{c.label}</button>
            ))}
            <button type="button" className="tree-confirm-btn" onClick={onCancel}>취소</button>
          </div>
        </div>,
        document.body,
      )}
    </>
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

// Class 를 지울 때 고를 수 있는 방법. 소속 인스턴스가 있으면 상위 Class 로 옮기거나 함께 지운다.
//   note: 확인 문구에 덧붙일 설명, choices: [{ label, opts }] (opts 는 deleteItem 의 세 번째 인자)
export function classDeleteChoices(ontology, uri) {
  const cls = ontology.classes[uri]
  const members = (ontology.instancesOf[uri] ?? []).filter(u => ontology.instances[u])
  if (!cls || members.length === 0) return { note: '', choices: [{ label: '삭제', opts: {} }] }
  const orphaned = members.filter(u => ontology.instances[u].types.every(t => t === uri || !ontology.classes[t])).length
  const hasSuper = cls.superClasses.some(s => ontology.classes[s])
  const choices = []
  if (hasSuper) choices.push({ label: '상위 Class로 옮기고 삭제', opts: { instances: 'lift' } })
  if (orphaned > 0) choices.push({ label: `인스턴스 ${orphaned.toLocaleString()}개도 삭제`, opts: { instances: 'remove' } })
  else choices.push({ label: '삭제', opts: {} })
  const n = members.length.toLocaleString()
  const note = orphaned > 0 && !hasSuper
    ? `인스턴스 ${n}개가 있습니다. 다른 Class가 없는 인스턴스는 함께 지워집니다.`
    : `인스턴스 ${n}개가 있습니다.`
  return { note, choices }
}
