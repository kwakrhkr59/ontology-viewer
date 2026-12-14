import { useEffect, useMemo, useRef, useState } from 'react'
import { getDisplayName } from '../utils/ttlParser'
import { makeComparator } from '../utils/sortItems'
import { RenameInput, RowActions, ConfirmPop, useRowEdit } from './RowEdit'

const PAGE = 100          // 한 묶음에서 한 번에 보여주는 수
const SEARCH_LIMIT = 200  // 검색 결과 한도
const NO_CLASS = '__none__'

function InstanceRow({ inst, lang, selected, onSelect, indent, sub, edit }) {
  const ref = useRef(null)
  const row = useRowEdit({ blocked: edit?.renameBlocked, onBlocked: edit?.onRenameBlocked })
  const name = getDisplayName(inst, lang)
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  return (
    <div>
    <div ref={ref} className={`list-item${selected ? ' selected' : ''}`} style={{ paddingLeft: indent }}
         onClick={() => onSelect(inst.uri)}
         onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(inst.uri) } }}
         tabIndex={0} title={inst.uri}>
      <span className="tree-instance-dot" />
      <span className="list-item-text">
        {row.renaming
          ? <RenameInput initial={name} onSave={v => edit.onRename(inst.uri, v)} onClose={row.stopRename} />
          : <span className="list-item-label" onDoubleClick={edit ? (e => { e.stopPropagation(); row.startRename() }) : undefined}>{name}</span>}
        {(sub || inst.hint) && <span className="list-item-sub">{[inst.hint, sub].filter(Boolean).join(' · ')}</span>}
      </span>
      {edit && !row.renaming && <RowActions onRename={row.startRename} onDelete={row.askDelete} />}
    </div>
    {row.confirming && (
      <ConfirmPop name={name} onConfirm={() => { row.cancelDelete(); edit.onDelete(inst.uri, 'instance') }} onCancel={row.cancelDelete} />
    )}
    </div>
  )
}

// 인스턴스를 소속 Class 별로 묶어 보여준다. 수가 많아 묶음은 접어 두고 나눠서 그린다.
export default function InstanceList({ ontology, query, lang, selectedUri, onSelect, edit, sortMode = 'name', sortDir = 'asc' }) {
  const [open, setOpen]     = useState(() => new Set())
  const [limits, setLimits] = useState({})
  const { classes, instances, instancesOf } = ontology

  const byName = useMemo(() => makeComparator(sortMode, ontology, lang, { dir: sortDir }), [sortMode, sortDir, ontology, lang])
  const byClass = useMemo(() => makeComparator(sortMode, ontology, lang, { isClass: true, dir: sortDir }), [sortMode, sortDir, ontology, lang])

  const groups = useMemo(() => {
    const list = Object.values(classes)
      .filter(cls => instancesOf[cls.uri])
      .sort(byClass)
      .map(cls => ({ key: cls.uri, label: getDisplayName(cls, lang), uris: instancesOf[cls.uri] }))
    const untyped = Object.values(instances).filter(i => !i.types.some(t => classes[t])).map(i => i.uri)
    if (untyped.length) list.push({ key: NO_CLASS, label: 'Class 없음', uris: untyped })
    return list.map(g => ({ ...g, items: g.uris.map(u => instances[u]).sort(byName) }))
  }, [classes, instances, instancesOf, lang, byName, byClass]) // eslint-disable-line react-hooks/exhaustive-deps

  const found = useMemo(() => {
    if (!query) return null
    return Object.values(instances)
      .filter(i => getDisplayName(i, lang).toLowerCase().includes(query) || i.uri.toLowerCase().includes(query))
      .sort(byName)
  }, [instances, query, lang, byName]) // eslint-disable-line react-hooks/exhaustive-deps

  // 다른 곳에서 인스턴스를 고르면 그 묶음을 펼쳐 보여준다.
  useEffect(() => {
    if (!instances[selectedUri]) return
    const group = groups.find(g => g.items.some(i => i.uri === selectedUri))
    if (!group) return
    const index = group.items.findIndex(i => i.uri === selectedUri)
    setOpen(prev => (groups.some(g => prev.has(g.key) && g.uris.includes(selectedUri)) ? prev : new Set(prev).add(group.key)))
    setLimits(prev => (index < (prev[group.key] ?? PAGE) ? prev : { ...prev, [group.key]: index + 1 }))
  }, [selectedUri]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = key => setOpen(prev => {
    const next = new Set(prev)
    next.has(key) ? next.delete(key) : next.add(key)
    return next
  })

  if (found) {
    if (!found.length) return <div className="sidebar-empty">검색 결과 없음</div>
    return (
      <>
        {found.slice(0, SEARCH_LIMIT).map(inst => (
          <InstanceRow key={inst.uri} inst={inst} lang={lang} indent={14} selected={selectedUri === inst.uri}
                       onSelect={onSelect} edit={edit}
                       sub={inst.types.filter(t => classes[t]).map(t => getDisplayName(classes[t], lang)).join(', ')} />
        ))}
        {found.length > SEARCH_LIMIT && (
          <div className="list-note">{found.length.toLocaleString()}개 중 {SEARCH_LIMIT}개만 보여줍니다. 검색어를 더 입력해 주세요.</div>
        )}
      </>
    )
  }

  return groups.map(group => {
    const isOpen = open.has(group.key)
    const limit  = limits[group.key] ?? PAGE
    return (
      <div key={group.key}>
        <div className="list-item" onClick={() => toggle(group.key)}
             onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(group.key) } }}
             tabIndex={0} aria-expanded={isOpen}>
          <span className="tree-toggle">
            <svg className={isOpen ? 'tree-chevron tree-chevron--open' : 'tree-chevron'} width="12" height="12"
                 viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6"
                 strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4.5 2.5L8 6l-3.5 3.5" />
            </svg>
          </span>
          <span className="list-item-label">{group.label}</span>
          <span className="list-item-count">{group.uris.length.toLocaleString()}</span>
        </div>

        {isOpen && (
          <div className="tree-children" style={{ '--guide-x': '18px' }}>
            {group.items.slice(0, limit).map(inst => (
              <InstanceRow key={inst.uri} inst={inst} lang={lang} indent={32}
                           selected={selectedUri === inst.uri} onSelect={onSelect} edit={edit} />
            ))}
            {group.items.length > limit && (
              <button className="list-more" onClick={() => setLimits(prev => ({ ...prev, [group.key]: limit + PAGE }))}>
                더 보기 ({(group.items.length - limit).toLocaleString()}개 남음)
              </button>
            )}
          </div>
        )}
      </div>
    )
  })
}
