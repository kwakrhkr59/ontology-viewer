import { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import InstanceList from './InstanceList'
import { loadSortMode, saveSortMode, loadSortDir, saveSortDir, makeComparator } from '../utils/sortItems'
import SortMenu from './SortMenu'
import { RenameInput, RowActions, ConfirmPop, useRowEdit, classDeleteChoices } from './RowEdit'
import { getDisplayName } from '../utils/ttlParser'

const TABS = [
  { id: 'classes',   label: 'Classes',    addType: 'class' },
  { id: 'objProps',  label: 'Obj Props',  addType: 'objectProperty' },
  { id: 'dataProps', label: 'Data Props', addType: 'dataProperty' },
]

function getAncestorPath(cls, classes, lang) {
  const path = []
  let current = cls
  const visited = new Set([cls.uri])
  while (true) {
    const parentUri = current.superClasses.find(s => classes[s] && !visited.has(s))
    if (!parentUri) break
    visited.add(parentUri)
    const parent = classes[parentUri]
    path.unshift(getDisplayName(parent, lang))
    current = parent
  }
  return path
}

const INDENT = 18

function ClassTreeNode({ cls, classes, depth, selectedUri, onSelect, expanded, onToggle, lang, parentUri = null, edit, icon, iconColor, cmp }) {
  const [renaming, setRenaming] = useState(false)
  if (depth > 30) return null

  const itemRef    = useRef(null)
  const childUris  = cls.subClasses.filter(uri => classes[uri])
  const hasChildren = childUris.length > 0
  const isExpanded  = expanded.has(cls.uri)
  const isSelected  = selectedUri === cls.uri

  useEffect(() => {
    if (isSelected) itemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [isSelected])

  const drag      = edit?.drag
  const isDragged = drag?.uri === cls.uri
  const canDrop   = !!drag && !isDragged && !drag.blocked.has(cls.uri) && drag.from !== cls.uri
  const [over, setOver] = useState(false)
  const confirming = edit?.confirmUri === cls.uri
  const startRename = () => { if (edit.renameBlocked) { edit.onRenameBlocked(); return } setRenaming(true) }

  const dragProps = edit ? {
    draggable: !confirming && !renaming,
    onDragStart: e => {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', cls.uri)
      edit.onDragStart(cls.uri, parentUri)
    },
    onDragEnd: () => { setOver(false); edit.onDragEnd() },
    onDragOver: e => { if (canDrop) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } },
    onDragEnter: () => { if (canDrop) setOver(true) },
    onDragLeave: e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false) },
    onDrop: e => { if (!canDrop) return; e.preventDefault(); setOver(false); edit.onDrop(cls.uri) },
  } : {}

  return (
    <div>
      <div
        ref={itemRef}
        className={`list-item${isSelected ? ' selected' : ''}${isDragged ? ' dragging' : ''}${drag && canDrop ? ' drop-ok' : ''}${over ? ' drop-over' : ''}`}
        style={{ paddingLeft: 8 + depth * INDENT }}
        {...dragProps}
        onClick={() => onSelect(cls.uri)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(cls.uri) } }}
        tabIndex={0}
        role="treeitem"
        aria-selected={isSelected}
        title={cls.uri}
      >
        {hasChildren ? (
          <span
            className="tree-toggle"
            onClick={e => { e.stopPropagation(); onToggle(cls.uri) }}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); onToggle(cls.uri) } }}
            tabIndex={-1}
          >
            <svg className={isExpanded ? 'tree-chevron tree-chevron--open' : 'tree-chevron'} width="12" height="12"
                 viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6"
                 strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4.5 2.5L8 6l-3.5 3.5" />
            </svg>
          </span>
        ) : (
          <span className="tree-toggle-placeholder" />
        )}
        {icon ? <span className="list-item-prop-icon" style={{ color: iconColor }}>{icon}</span> : <span className="tree-class-dot" />}
        {renaming ? (
          <RenameInput initial={getDisplayName(cls, lang)} onSave={v => edit.onRename(cls.uri, v)} onClose={() => setRenaming(false)} />
        ) : (
          <span className="list-item-label"
                onDoubleClick={edit ? (e => { e.stopPropagation(); startRename() }) : undefined}>
            {getDisplayName(cls, lang)}
          </span>
        )}
        {hasChildren && <span className="list-item-count">{childUris.length}</span>}
        {edit && !drag && !renaming && (
          <span className="tree-actions">
            <button type="button" className="tree-action" title="이름 수정" aria-label="이름 수정"
                    onClick={e => { e.stopPropagation(); startRename() }}>✎</button>
            <button type="button" className="tree-action" title="하위 Class 추가" aria-label="하위 Class 추가"
                    onClick={e => { e.stopPropagation(); edit.onAddSub(cls.uri) }}>＋</button>
            <button type="button" className="tree-action tree-action--danger" title="삭제" aria-label="삭제"
                    onClick={e => { e.stopPropagation(); edit.onAskDelete(cls.uri) }}>✕</button>
          </span>
        )}
      </div>

      {confirming && (
        <ConfirmPop name={getDisplayName(cls, lang)} note={edit.deleteInfo.note} choices={edit.deleteInfo.choices}
                    onConfirm={opts => edit.onConfirmDelete(cls.uri, opts)} onCancel={edit.onCancelDelete} />
      )}

      {isExpanded && hasChildren && (
        <div className="tree-children" style={{ '--guide-x': `${18 + depth * INDENT}px` }}>
          {childUris
            .map(uri => classes[uri])
            .sort(cmp)
            .map(child => (
              <ClassTreeNode
                key={child.uri}
                cls={child}
                classes={classes}
                depth={depth + 1}
                selectedUri={selectedUri}
                onSelect={onSelect}
                expanded={expanded}
                onToggle={onToggle}
                lang={lang}
                parentUri={cls.uri}
                edit={edit}
                icon={icon}
                iconColor={iconColor}
                cmp={cmp}
              />
            ))}
        </div>
      )}
    </div>
  )
}

function PropRow({ prop, type, selected, lang, onSelect, icon, color, edit }) {
  const row = useRowEdit({ blocked: edit?.renameBlocked, onBlocked: edit?.onRenameBlocked })
  const name = getDisplayName(prop, lang)
  return (
    <div>
      <div
        className={`list-item${selected ? ' selected' : ''}`}
        style={{ paddingLeft: 8 }}
        onClick={() => onSelect(prop.uri, type)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(prop.uri, type) } }}
        tabIndex={0}
        title={prop.uri}
      >
        <span className="list-item-prop-icon" style={{ color }}>{icon}</span>
        {row.renaming
          ? <RenameInput initial={name} onSave={v => edit.onRename(prop.uri, type, v)} onClose={row.stopRename} />
          : <span className="list-item-label" onDoubleClick={edit ? (e => { e.stopPropagation(); row.startRename() }) : undefined}>{name}</span>}
        {edit && !row.renaming && <RowActions onRename={row.startRename} onDelete={row.askDelete} />}
      </div>
      {row.confirming && (
        <ConfirmPop name={name} onConfirm={() => { row.cancelDelete(); edit.onDelete(prop.uri, type) }} onCancel={row.cancelDelete} />
      )}
    </div>
  )
}

const TAB_DATA = { classes: 'classes', objProps: 'objectProperties', dataProps: 'dataProperties', instances: 'instances' }

const ADD_LABELS = {
  class:          'Class 추가',
  objectProperty: 'Object Property 추가',
  dataProperty:   'Data Property 추가',
  instance:       'Instance 추가',
}

export default function Sidebar({ ontology, selectedItem, onSelectClass, onSelectProperty, lang, onAdd, onSelectInstance, onAddSub, onMoveClass, onRenameClass, onRenameBlocked, onRenameProperty, onRenameInstance, onDeleteItem }) {
  const [drag, setDrag]           = useState(null)   // { uri, from, blocked:Set }
  const [rootOver, setRootOver]   = useState(false)
  const [confirmUri, setConfirmUri] = useState(null)
  const cancelDelete = useCallback(() => setConfirmUri(null), [])
  const [activeTab, setActiveTab]     = useState('classes')
  const [query, setQuery]             = useState('')
  const [sortMode, setSortMode]       = useState(loadSortMode)
  const [sortDir, setSortDir]         = useState(loadSortDir)
  const changeSortDir = dir => { setSortDir(dir); saveSortDir(dir) }
  // '많은 순'은 Class·인스턴스 목록에서만 고를 수 있다. 다른 목록에서는 이름순으로 보인다.
  const countable = activeTab === 'classes' || activeTab === 'instances'
  const sortChoice = sortMode === 'count' && !countable ? 'name' : sortMode
  const changeSort = mode => { setSortMode(mode); saveSortMode(mode) }
  // 목록마다 쓰는 비교 함수. '많은 순'은 Class 목록에서만 뜻이 있다.
  const cmp = useMemo(() => makeComparator(sortMode, ontology, lang, { isClass: activeTab === 'classes', dir: sortDir }), [sortMode, sortDir, ontology, lang, activeTab])
  const [expanded, setExpanded]       = useState(new Set())
  const [tabsOverflow, setTabsOverflow] = useState(false)
  const tabListRef = useRef(null)

  useEffect(() => {
    const el = tabListRef.current
    if (!el) return
    const check = () => setTabsOverflow(el.scrollWidth > el.clientWidth)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const handleTabClick = (tabId) => {
    setActiveTab(tabId)
    setQuery('')
    requestAnimationFrame(() => {
      tabListRef.current?.querySelector(`[data-tab="${tabId}"]`)
        ?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    })
  }

  const onToggle = (uri) => {
    setExpanded(prev => {
      const next = new Set(prev)
      next.has(uri) ? next.delete(uri) : next.add(uri)
      return next
    })
  }

  const q = query.toLowerCase().trim()

  // 속성·인스턴스 행의 이름 수정·삭제(편집 모드에서만)
  const rowEdit = onRenameProperty ? {
    renameBlocked: lang === 'en', onRenameBlocked,
    onRename: onRenameProperty, onDelete: onDeleteItem,
  } : null

  // 지금 탭의 트리 항목들. 속성은 superProps 를 Class 와 같은 모양(superClasses/subClasses)으로 맞춰 같은 트리 컴포넌트를 쓴다.
  const kind = activeTab === 'objProps' ? 'objectProperty' : activeTab === 'dataProps' ? 'dataProperty' : 'class'
  const treeMap = useMemo(() => {
    if (!ontology) return {}
    if (kind === 'class') return ontology.classes
    const props = kind === 'objectProperty' ? ontology.objectProperties : ontology.dataProperties
    const out = {}
    Object.values(props).forEach(p => {
      out[p.uri] = { ...p, superClasses: (p.superProps ?? []).filter(u => props[u]), subClasses: [] }
    })
    Object.values(out).forEach(p => p.superClasses.forEach(sup => out[sup].subClasses.push(p.uri)))
    return out
  }, [ontology, kind])

  // 트리 편집(편집 모드에서만): 하위 추가·삭제·드래그로 위치 이동·이름 수정
  const edit = useMemo(() => {
    if (!ontology || !onMoveClass) return null
    const descendants = (uri) => {
      const seen = new Set([uri]); const stack = [uri]
      while (stack.length) for (const x of treeMap[stack.pop()]?.subClasses ?? []) if (!seen.has(x)) { seen.add(x); stack.push(x) }
      return seen
    }
    const classes = ontology.classes
    const deleteInfo = kind === 'class' && confirmUri && classes[confirmUri]
      ? classDeleteChoices(ontology, confirmUri)
      : { note: '', choices: [{ label: '삭제', opts: {} }] }
    return {
      drag, confirmUri, deleteInfo, renameBlocked: lang === 'en', onRenameBlocked,
      onAddSub: uri => onAddSub(uri, kind),
      onRename: kind === 'class' ? onRenameClass : (uri, v) => onRenameProperty(uri, kind, v),
      onAskDelete: setConfirmUri,
      onCancelDelete: cancelDelete,
      onConfirmDelete: (uri, opts) => { setConfirmUri(null); onDeleteItem(uri, kind, opts) },
      onDragStart: (uri, from) => {
        const blocked = descendants(uri)          // 자기 자신과 모든 하위 항목: 순환 방지
        setConfirmUri(null)
        setTimeout(() => setDrag({ uri, from, blocked }), 0)  // 드래그 시작 직후에 DOM을 바꾸면 브라우저가 드래그를 취소한다
      },
      onDragEnd: () => { setDrag(null); setRootOver(false) },
      onDrop: (to) => { if (drag) onMoveClass(drag.uri, drag.from, to, kind); setDrag(null); setRootOver(false) },
    }
  }, [ontology, treeMap, kind, onMoveClass, onAddSub, onDeleteItem, onRenameClass, onRenameProperty, onRenameBlocked, lang, drag, confirmUri])

  const rootClasses = useMemo(() => (
    Object.values(treeMap)
      .filter(cls => cls.superClasses.every(sup => !treeMap[sup]))
      .sort(cmp)
  ), [treeMap, cmp])

  const flatFiltered = useMemo(() => {
    if (!ontology || !q) return null
    return Object.values(ontology.classes)
      .filter(cls => getDisplayName(cls, lang).toLowerCase().includes(q) || cls.uri.toLowerCase().includes(q))
      .sort((a, b) => getDisplayName(a, lang).localeCompare(getDisplayName(b, lang)))
  }, [ontology, q, lang])

  const filteredProps = useMemo(() => {
    if (!ontology) return []
    const src = activeTab === 'objProps'
      ? Object.values(ontology.objectProperties)
      : Object.values(ontology.dataProperties)
    return src
      .filter(p => !q || getDisplayName(p, lang).toLowerCase().includes(q) || p.uri.toLowerCase().includes(q))
      .sort((a, b) => getDisplayName(a, lang).localeCompare(getDisplayName(b, lang)))
  }, [ontology, activeTab, q, lang])

  // 선택된 클래스가 변경되면 트리에서 조상 노드를 자동 펼침
  useEffect(() => {
    if (!ontology || !selectedItem || selectedItem.type !== 'class') return
    const cls = ontology.classes[selectedItem.uri]
    if (!cls) return
    const ancestors = new Set()
    let current = cls
    const visited = new Set([cls.uri])
    while (true) {
      const parentUri = current.superClasses.find(s => ontology.classes[s] && !visited.has(s))
      if (!parentUri) break
      visited.add(parentUri)
      ancestors.add(parentUri)
      current = ontology.classes[parentUri]
    }
    if (ancestors.size > 0) {
      setExpanded(prev => {
        const next = new Set(prev)
        ancestors.forEach(uri => next.add(uri))
        return next
      })
    }
  }, [selectedItem?.uri, selectedItem?.type]) // eslint-disable-line react-hooks/exhaustive-deps

  const selectedUri  = selectedItem?.uri
  const selectedType = selectedItem?.type
  const hasInstances = !!ontology && Object.keys(ontology.instances).length > 0
  // 편집 모드에서는 인스턴스가 아직 없어도 탭을 보여줘서 첫 인스턴스를 만들 수 있게 한다.
  const showInstTab = hasInstances || !!onAdd
  const tabs = showInstTab ? [...TABS, { id: 'instances', label: 'Instances', addType: 'instance' }] : TABS
  const activeTabDef = tabs.find(t => t.id === activeTab)

  // 그래프나 상세 패널에서 인스턴스를 고르면 Instances 탭으로 옮긴다.
  useEffect(() => {
    if (selectedType !== 'instance' || activeTab === 'instances') return
    setActiveTab('instances')
    setQuery('')
  }, [selectedUri, selectedType]) // eslint-disable-line react-hooks/exhaustive-deps

  // 인스턴스가 없는 파일을 새로 열면 Classes 탭으로 돌아간다.
  useEffect(() => {
    if (activeTab === 'instances' && !showInstTab) setActiveTab('classes')
  }, [activeTab, showInstTab])

  const renderTree = () => {
    const isProp = kind !== 'class'
    const noun = isProp ? '속성' : 'Class'
    return (
      <>
        {rootClasses.map(cls => (
          <ClassTreeNode
            key={cls.uri}
            cls={cls}
            classes={treeMap}
            depth={0}
            selectedUri={isProp && selectedType !== kind ? null : selectedUri}
            onSelect={isProp ? (uri => onSelectProperty(uri, kind)) : onSelectClass}
            expanded={expanded}
            onToggle={onToggle}
            lang={lang}
            edit={edit}
            icon={isProp ? (kind === 'objectProperty' ? '→' : '#') : undefined}
            iconColor={isProp ? (kind === 'objectProperty' ? 'var(--obj-fg)' : 'var(--data-fg)') : undefined}
            cmp={cmp}
          />
        ))}
        {edit && drag && drag.from !== null && (
          <div
            className={`tree-root-drop${rootOver ? ' drop-over' : ''}`}
            onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
            onDragEnter={() => setRootOver(true)}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setRootOver(false) }}
            onDrop={e => { e.preventDefault(); edit.onDrop(null) }}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 11V3M3.5 6.5L7 3l3.5 3.5" /></svg>
            최상위로 이동
          </div>
        )}
      </>
    )
  }

  return (
    <div className="sidebar">
      <div className={`sidebar-tabs${tabsOverflow ? ' tabs-overflowing' : ''}${showInstTab ? ' sidebar-tabs--four' : ''}`}>
        <div className="sidebar-tab-list" ref={tabListRef}>
          {tabs.map(tab => (
            <div
              key={tab.id}
              data-tab={tab.id}
              className={`sidebar-tab${activeTab === tab.id ? ' active' : ''}`}
              onClick={() => handleTabClick(tab.id)}
            >
              {tab.label}
              {ontology && <span className="sidebar-tab-count">{Object.keys(ontology[TAB_DATA[tab.id]]).length.toLocaleString()}</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="sidebar-search">
        <svg className="sidebar-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none"
             stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.5 10.5L14 14" />
        </svg>
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="이름 또는 URI 검색" aria-label="검색" />
        {ontology && <SortMenu value={sortChoice} onChange={changeSort} dir={sortDir} onDirChange={changeSortDir} countable={countable} />}
      </div>

      <div className="sidebar-list">
        {!ontology && (
          <div className="sidebar-empty">
            <div className="sidebar-empty-icon">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                <rect x="2" y="2" width="28" height="28" rx="6" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" opacity=".4"/>
                <path d="M10 16h12M16 10v12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".5"/>
              </svg>
            </div>
            TTL 파일을 열면<br />목록이 표시됩니다
          </div>
        )}

        {ontology && activeTab === 'classes' && (
          q
            ? flatFiltered.length === 0
              ? <div className="sidebar-empty">검색 결과 없음</div>
              : flatFiltered.map(cls => {
                const path = getAncestorPath(cls, ontology.classes, lang)
                return (
                  <div
                    key={cls.uri}
                    className={`list-item${selectedUri === cls.uri ? ' selected' : ''}`}
                    style={{ alignItems: 'flex-start' }}
                    onClick={() => onSelectClass(cls.uri)}
                    title={cls.uri}
                  >
                    <span className="tree-toggle-placeholder" style={{ marginTop: 2 }} />
                    <span className="tree-class-dot" style={{ flexShrink: 0, marginTop: 5 }} />
                    <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                      <span className="list-item-label" style={{ display: 'block' }}>{getDisplayName(cls, lang)}</span>
                      {path.length > 0 && (
                        <span style={{ display: 'block', fontSize: 10, color: 'var(--text3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {path.join(' › ')}
                        </span>
                      )}
                    </div>
                  </div>
                )
              })
            : rootClasses.length === 0
              ? <div className="sidebar-empty">클래스 없음</div>
              : renderTree()
        )}

        {ontology && activeTab === 'objProps' && (
          filteredProps.length === 0
            ? <div className="sidebar-empty">검색 결과 없음</div>
            : q ? filteredProps.map(prop => (
                <PropRow key={prop.uri} prop={prop} type="objectProperty" lang={lang} edit={rowEdit}
                         selected={selectedType === 'objectProperty' && selectedUri === prop.uri}
                         onSelect={onSelectProperty} icon="→" color="var(--obj-fg)" />
              )) : renderTree()
        )}

        {ontology && activeTab === 'dataProps' && (
          filteredProps.length === 0
            ? <div className="sidebar-empty">검색 결과 없음</div>
            : q ? filteredProps.map(prop => (
                <PropRow key={prop.uri} prop={prop} type="dataProperty" lang={lang} edit={rowEdit}
                         selected={selectedType === 'dataProperty' && selectedUri === prop.uri}
                         onSelect={onSelectProperty} icon="#" color="var(--data-fg)" />
              )) : renderTree()
        )}

        {!hasInstances && activeTab === 'instances' && (
          <div className="sidebar-empty">인스턴스가 없습니다. 아래 버튼으로 추가하세요.</div>
        )}

        {hasInstances && activeTab === 'instances' && (
          <InstanceList ontology={ontology} query={q} lang={lang} sortMode={sortMode} sortDir={sortDir}
                        selectedUri={selectedType === 'instance' ? selectedUri : null} onSelect={onSelectInstance}
                        edit={onRenameInstance ? { ...rowEdit, onRename: onRenameInstance } : null} />
        )}

        <div style={{ height: 8 }} />
      </div>

      {ontology && onAdd && activeTabDef?.addType && (
        <button className="sidebar-add" onClick={() => onAdd(activeTabDef.addType)}>
          <span aria-hidden="true">+</span>
          {ADD_LABELS[activeTabDef.addType]}
        </button>
      )}
    </div>
  )
}
