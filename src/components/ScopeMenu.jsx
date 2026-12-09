import { useEffect, useLayoutEffect, useRef } from 'react'

function Row({ row, included, onToggle }) {
  const ref = useRef(null)
  const on = row.keys.filter(k => included.has(k)).length
  const checked = row.keys.length > 0 && on === row.keys.length
  useEffect(() => { ref.current.indeterminate = on > 0 && !checked })

  return (
    <label className={`scope-row${row.keys.length ? '' : ' scope-row--empty'}`}>
      <input ref={ref} type="checkbox" checked={checked} disabled={!row.keys.length}
             onChange={() => onToggle(row.keys)} />
      <span className="scope-name">{row.label}</span>
      <span className="scope-count">{row.count}</span>
    </label>
  )
}

// 노드 우클릭 메뉴: 이 클래스에서 어떤 연결을 펼쳐 둘지 고른다. 체크하면 추가, 해제하면 삭제.
export default function ScopeMenu({ menu, onToggle, onClose }) {
  const ref = useRef(null)

  // 그래프 밖으로 넘치지 않게 위치를 당긴다
  useLayoutEffect(() => {
    const el = ref.current, box = el.parentElement
    el.style.left = `${Math.max(8, Math.min(menu.x, box.clientWidth - el.offsetWidth - 8))}px`
    el.style.top  = `${Math.max(8, Math.min(menu.y, box.clientHeight - el.offsetHeight - 8))}px`
  }, [menu.uri, menu.x, menu.y])

  useEffect(() => {
    const onDown = e => { if (!ref.current?.contains(e.target)) onClose() }
    const onKey  = e => {
      if (e.key !== 'Escape') return
      e.stopPropagation() // Esc 한 번에 상세 패널까지 닫히지 않게
      onClose()
    }
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [onClose])

  const row = r => <Row key={r.id} row={r} included={menu.included} onToggle={onToggle} />

  return (
    <div className="scope-menu" ref={ref} role="dialog" aria-label={`${menu.title} 확장 범위`}
         onContextMenu={e => e.preventDefault()}>
      <div className="scope-title" title={menu.uri}>{menu.title}</div>
      <div className="scope-group">{menu.rows.map(row)}</div>
      {menu.properties.length > 0 && (
        <div className="scope-group">
          <div className="scope-heading">Object Property</div>
          {menu.properties.map(row)}
        </div>
      )}
    </div>
  )
}
