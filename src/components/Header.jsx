import { useRef } from 'react'
import SidebarIcon from './SidebarIcon'

function ArrowIcon({ flip }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
         style={flip ? { transform: 'scaleX(-1)' } : undefined}>
      <path d="M6 3.5L3 6.5l3 3 M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7" />
    </svg>
  )
}

export default function Header({ ontology, fileName, onFileLoad, onExport, canUndo, canRedo, onUndo, onRedo, sidebarOpen, onToggleSidebar, canEdit, editMode, onStartEdit, onFinishEdit, onCancelEdit }) {
  const inputRef = useRef(null)

  const handleFile = (e) => {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => onFileLoad(file.name, ev.target.result)
    reader.readAsText(file)
    e.target.value = ''
  }

  const sidebarLabel = sidebarOpen ? '목록 접기' : '목록 열기'

  return (
    <header className="header">
      <button className="icon-btn header-sidebar-btn" onClick={onToggleSidebar} aria-pressed={sidebarOpen}
              title={sidebarLabel} aria-label={sidebarLabel}>
        <SidebarIcon />
      </button>

      <span className="header-logo-text">
        Ontology<strong>Viewer</strong>
      </span>

      {fileName && (
        <>
          <div className="header-divider" />
          <span className="header-file" title={fileName}>{fileName}</span>
        </>
      )}

      <div className="header-right">
        {ontology && (
          <>
            <button className="icon-btn" onClick={onUndo} disabled={!canUndo} title="실행 취소 (Ctrl+Z)" aria-label="실행 취소">
              <ArrowIcon />
            </button>
            <button className="icon-btn" onClick={onRedo} disabled={!canRedo} title="다시 실행 (Ctrl+Y)" aria-label="다시 실행">
              <ArrowIcon flip />
            </button>
          </>
        )}

        {!editMode && (
          <button className="header-btn header-btn--primary"
                  onClick={() => inputRef.current.click()} title="TTL, OWL, N3 파일 열기">
            열기
          </button>
        )}
        <input ref={inputRef} type="file" accept=".ttl,.owl,.n3" style={{ display: 'none' }} onChange={handleFile} />

        {ontology && canEdit && !editMode && (
          <button className="header-btn" onClick={onStartEdit} title="편집 모드 켜기">
            편집
          </button>
        )}

        {editMode && (
          <>
            <button className="header-btn" onClick={onCancelEdit} title="편집을 시작한 때의 상태로 되돌리고 끝내기">
              취소
            </button>
            <button className="header-btn header-btn--done" onClick={onFinishEdit} title="지금 상태로 편집 끝내기">
              편집 완료
            </button>
          </>
        )}

        {ontology && !editMode && (
          <button className="header-btn header-btn--soft" onClick={onExport} title="편집한 내용을 TTL 파일로 저장">
            내보내기
          </button>
        )}
      </div>
    </header>
  )
}
