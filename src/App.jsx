import { useState, useCallback, useRef, useMemo, useEffect } from 'react'
import { parseTTLText, getAvailableLangs } from './utils/ttlParser'
import { serializeToTTL } from './utils/ttlSerializer'
import { relabel } from './components/RowEdit'
import { applyInstanceEdit, editModel, createInstance, removeInstance, setInstanceTypes } from './utils/instanceEdit'
import Header from './components/Header'
import Sidebar from './components/Sidebar'
import DetailPanel from './components/DetailPanel'
import GraphView from './components/GraphView'
import EditModal from './components/EditModal'

const ACCEPTED_EXTS = ['ttl', 'owl', 'n3']

// 폰처럼 좁은 화면(또는 가로로 눕힌 폰)이면 목록은 서랍, 상세는 아래 시트로 바뀐다.
const MOBILE_QUERY = '(max-width: 720px), (max-height: 480px) and (pointer: coarse)'

function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches)
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY)
    const on = () => setMobile(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return mobile
}

const SIDEBAR_MIN = 220
const DETAIL_MIN  = 280

// 편집은 스키마만 바꾼다. 인스턴스와 보존 트리플은 크고 바뀌지 않으므로 함께 쓴다.
// 파일에서 owl:unionOf 로 묶여 있던 Domain/Range 에 새로 더한 값은 같은 union 에 넣는다.
// (따로 쓰면 rdfs:domain 이 여러 개가 되어 '모두에 속함'이라는 뜻으로 바뀐다)
function growUnions(unions, before, after) {
  if (!unions?.length) return unions ?? []
  const added = after.filter(u => !before.includes(u))
  return unions.map((g, i) => {
    const kept = g.filter(u => after.includes(u))
    return i === 0 ? [...kept, ...added.filter(a => !kept.includes(a))] : kept
  })
}

function cloneOntology(ont) {
  const { instances, instancesOf, extra, origin, order, ...schema } = ont
  return { ...JSON.parse(JSON.stringify(schema)), instances, instancesOf, extra, origin, order }
}

export default function App() {
  const [ontState, setOntState] = useState({ past: [], present: null, future: [] })
  const ontology = ontState.present
  const canUndo  = ontState.past.length > 0
  const canRedo  = ontState.future.length > 0
  const [fileName, setFileName]         = useState(null)
  const [selectedItem, setSelectedItem] = useState(null)
  const [parseError, setParseError]     = useState(null)
  const [lang, setLang]                 = useState('en')
  const [toast, setToast]               = useState({ msg: '', visible: false })
  const isMobile = useIsMobile()
  const [editMode, setEditMode]         = useState(false)
  const [dirty, setDirty]               = useState(false) // 내보내지 않은 변경이 있는지
  const [sidebarOpen, setSidebarOpen]   = useState(() => !window.matchMedia(MOBILE_QUERY).matches)
  const [detailOpen, setDetailOpen]     = useState(true)
  const [isDragging, setIsDragging]     = useState(false)
  const [fullscreen, setFullscreen]     = useState(false)
  const [editModal, setEditModal]       = useState(null) // { mode: 'add'|'edit', type, uri? } | null
  const [sidebarWidth, setSidebarWidth] = useState(260)
  const [detailWidth, setDetailWidth]   = useState(340)
  const [isResizing, setIsResizing]     = useState(false)
  const sidebarWidthRef = useRef(260)
  const detailWidthRef  = useRef(340)
  const toastTimer   = useRef(null)
  const dragCounter  = useRef(0)

  const showToast = useCallback((msg) => {
    clearTimeout(toastTimer.current)
    setToast({ msg, visible: true })
    toastTimer.current = setTimeout(() => setToast(t => ({ ...t, visible: false })), 2000)
  }, [])

  // 파일 로드 시 히스토리 초기화
  const resetOntology = useCallback((ont) => {
    setDirty(false)
    setOntState({ past: [], present: ont, future: [] })
  }, [])

  // 뮤테이션 시 히스토리 자동 저장
  const setOntology = useCallback((updater) => {
    setDirty(true)
    setOntState(prev => {
      const newPresent = typeof updater === 'function' ? updater(prev.present) : updater
      return {
        past: [...prev.past.slice(-19), prev.present].filter(p => p !== null),
        present: newPresent,
        future: [],
      }
    })
  }, [])

  const undo = useCallback(() => {
    setOntState(prev => {
      if (!prev.past.length) return prev
      return {
        past: prev.past.slice(0, -1),
        present: prev.past[prev.past.length - 1],
        future: [prev.present, ...prev.future].slice(0, 20),
      }
    })
    setSelectedItem(null)
    showToast('실행 취소')
  }, [showToast])

  const redo = useCallback(() => {
    setOntState(prev => {
      if (!prev.future.length) return prev
      return {
        past: [...prev.past, prev.present],
        present: prev.future[0],
        future: prev.future.slice(1),
      }
    })
    setSelectedItem(null)
    showToast('다시 실행')
  }, [showToast])

  useEffect(() => {
    const onKey = (e) => {
      const ctrl = e.ctrlKey || e.metaKey
      if (!ctrl) return
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (!e.shiftKey && e.key === 'z') { e.preventDefault(); undo() }
      if (e.key === 'y' || (e.shiftKey && e.key === 'z')) { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  useEffect(() => { sidebarWidthRef.current = sidebarWidth }, [sidebarWidth])
  useEffect(() => { detailWidthRef.current  = detailWidth  }, [detailWidth])

  const startResize = useCallback((which, e) => {
    e.preventDefault()
    const startX     = e.clientX
    const startW     = which === 'sidebar' ? sidebarWidthRef.current : detailWidthRef.current
    const [MIN, LIMIT] = which === 'sidebar' ? [SIDEBAR_MIN, 520] : [DETAIL_MIN, 600]
    // 반대쪽 패널을 빼고도 그래프가 320px 은 남도록 최대 너비를 제한한다.
    const other = document.querySelector(which === 'sidebar' ? '.detail-dock' : '.sidebar')?.offsetWidth ?? 0
    const MAX = Math.max(MIN, Math.min(LIMIT, window.innerWidth - other - 320))
    const SNAP_W     = which === 'sidebar' ? 120 : 150  // 드래그를 이 값 미만까지 당겼을 때만 닫힘
    const COLLAPSE_FLOOR = 48  // 닫힘 존에서도 계속 좁아지는 모습을 보여줄 하한선
    const DEFAULT_W  = which === 'sidebar' ? 260 : 340
    setIsResizing(true)
    let lastRawW = startW  // 클램프 전 원시 너비 추적
    const onMove = ev => {
      // 상세 패널은 오른쪽에 있으므로 왼쪽으로 끌수록 넓어진다.
      const rawW = startW + (which === 'sidebar' ? 1 : -1) * (ev.clientX - startX)
      lastRawW = rawW
      // MIN 밑으로 당기면 그 자리에서 멈춘 것처럼 보이다가 놓는 순간 갑자기 닫혀버리면
      // 사용자가 놀라므로, 닫힘 판정 구간(SNAP_W)에 들어서는 동안에도 계속 좁아지는
      // 모습을 보여줘 "더 당기면 닫힌다"는 걸 시각적으로 미리 알 수 있게 한다.
      const w = rawW >= MIN ? Math.min(MAX, rawW) : Math.max(COLLAPSE_FLOOR, rawW)
      which === 'sidebar' ? setSidebarWidth(w) : setDetailWidth(w)
    }
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      setIsResizing(false)
      if (lastRawW < SNAP_W) {
        if (which === 'sidebar') { setSidebarOpen(false); setSidebarWidth(DEFAULT_W) }
        else                     { setDetailOpen(false);  setDetailWidth(DEFAULT_W)  }
      } else if (lastRawW < MIN) {
        // 닫힘 구간까지는 안 갔지만 미리보기 축소값(<MIN)에서 놓은 경우 실제 최소값으로 스냅
        which === 'sidebar' ? setSidebarWidth(MIN) : setDetailWidth(MIN)
      }
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }, [])

  // 편집은 데스크톱에서만. 폰 화면이 되면 편집 모드를 끈다.
  useEffect(() => { if (isMobile) setEditMode(false) }, [isMobile])

  // 편집을 시작할 때의 상태를 기억해 두었다가, 취소하면 그 상태로 되돌린다.
  const editBase = useRef(null)
  const startEdit = useCallback(() => {
    editBase.current = { state: ontState, dirty }
    setEditMode(true)
  }, [ontState, dirty])

  const finishEdit = useCallback(() => {
    setEditMode(false)
    setEditModal(null)
    editBase.current = null
    if (dirty) showToast('편집을 마쳤습니다. 내보내기를 눌러야 파일로 저장됩니다')
  }, [dirty, showToast])

  const cancelEdit = useCallback(() => {
    const base = editBase.current
    if (base) {
      setOntState(base.state)
      setDirty(base.dirty)
      setSelectedItem(null)
      if (ontState.present !== base.state.present) showToast('편집을 취소했습니다')
    }
    editBase.current = null
    setEditMode(false)
    setEditModal(null)
  }, [ontState, showToast])

  // 변경한 뒤 내보내지 않고 창을 닫으면 잃게 되므로 한 번 묻는다.
  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // 폭이 바뀌어 폰 화면이 되면 서랍은 닫고, 데스크톱으로 돌아오면 다시 연다.
  const wasMobile = useRef(isMobile)
  useEffect(() => {
    if (wasMobile.current !== isMobile) setSidebarOpen(!isMobile)
    wasMobile.current = isMobile
  }, [isMobile])

  // 시트의 손잡이를 아래로 끌면 닫는다.
  const swipeRef = useRef(null)
  const onGripStart = useCallback(e => { swipeRef.current = e.touches[0].clientY }, [])
  const onGripMove  = useCallback(e => {
    if (swipeRef.current != null && e.touches[0].clientY - swipeRef.current > 50) {
      swipeRef.current = null
      setDetailOpen(false)
    }
  }, [])

  // Esc: 전체화면이면 먼저 빠져나오고, 아니면 상세 패널 닫기
  useEffect(() => {
    const onEsc = e => {
      if (e.key !== 'Escape' || editModal) return
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      if (fullscreen) setFullscreen(false)
      else setDetailOpen(false)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [editModal, fullscreen])

  const handleFileLoad = useCallback((name, text) => {
    try {
      const parsed = parseTTLText(text)
      resetOntology(parsed)
      setFileName(name)
      // 불러오면 오른쪽 패널에 온톨로지 정보를 먼저 띄운다
      setSelectedItem({ type: 'ontology', uri: '' })
      setDetailOpen(true)
      setParseError(null)
      const langs = getAvailableLangs(parsed)
      setLang(langs.has('en') ? 'en' : langs.has('ko') ? 'ko' : [...langs][0] || 'en')
      const instanceCount = Object.keys(parsed.instances).length
      showToast(`파일을 불러왔습니다 (클래스 ${Object.keys(parsed.classes).length}개${instanceCount ? `, 인스턴스 ${instanceCount.toLocaleString()}개` : ''})`)
    } catch (err) {
      console.error('[OntologyViewer] parse error:', err)
      setParseError(err.message)
      resetOntology(null)
    }
  }, [showToast, resetOntology])

  const loadFile = useCallback((file) => {
    if (!file) return
    const ext = file.name.split('.').pop().toLowerCase()
    if (!ACCEPTED_EXTS.includes(ext)) {
      showToast('TTL / OWL / N3 파일만 지원합니다')
      return
    }
    const reader = new FileReader()
    reader.onload = (ev) => handleFileLoad(file.name, ev.target.result)
    reader.readAsText(file)
  }, [handleFileLoad, showToast])

  // ── Drag & Drop ───────────────────────────────────────────
  const hasFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes('Files')

  const handleDragEnter = useCallback((e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragCounter.current++
    if (dragCounter.current === 1) setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragCounter.current--
    if (dragCounter.current === 0) setIsDragging(false)
  }, [])

  const handleDragOver  = useCallback((e) => { if (hasFiles(e)) e.preventDefault() }, [])

  const handleDrop = useCallback((e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragCounter.current = 0
    setIsDragging(false)
    loadFile(e.dataTransfer.files[0])
  }, [loadFile])

  // ── Selection ─────────────────────────────────────────────
  // 항목을 고르면 상세 패널이 열린다. (선택과 같은 렌더에서 열어야 그래프가 줄어든 크기를 기준으로 배치된다)
  const select = useCallback((item) => {
    setSelectedItem(item)
    setDetailOpen(true)
    // 서랍에서 고르면 서랍을 닫아 그래프가 보이게 한다. (그래프 안에서 고른 것은 해당 없음)
    if (!item.fromGraph && window.matchMedia(MOBILE_QUERY).matches) setSidebarOpen(false)
  }, [])
  const handleSelectClass    = useCallback((uri) => select({ type: 'class', uri }), [select])
  const handleSelectProperty = useCallback((uri, type) => select({ type, uri }), [select])
  const handleSelectInstance = useCallback((uri) => select({ type: 'instance', uri }), [select])
  const updatePrefixes       = useCallback(prefixes => setOntology(prev => ({ ...prev, prefixes })), [setOntology])
  const openOverview         = useCallback(() => select({ type: 'ontology', uri: '' }), [select])
  const closeDetail          = useCallback(() => setDetailOpen(false), [])
  const clearSelection       = useCallback(() => setSelectedItem(null), [])
  // 그래프 안에서 고른 항목: 상세 패널만 갱신하고 그래프는 다시 그리지 않는다 (확장 상태 유지)
  const handleGraphSelectClass    = useCallback((uri) => select({ type: 'class', uri, fromGraph: true }), [select])
  const handleGraphSelectProperty = useCallback((uri, type) => select({ type, uri, fromGraph: true }), [select])
  const handleGraphSelectInstance = useCallback((uri) => select({ type: 'instance', uri, fromGraph: true }), [select])

  // ── Mutations ─────────────────────────────────────────────
  const addClass = useCallback((data) => {
    setOntology(prev => {
      const next = cloneOntology(prev)
      next.classes[data.uri] = {
        uri: data.uri,
        labels: data.labels,
        comments: data.comments,
        superClasses: data.superClasses,
        subClasses: [],
        outObjProps: [],
        inObjProps: [],
        dataProps: [],
      }
      data.superClasses.forEach(supUri => {
        if (next.classes[supUri]) next.classes[supUri].subClasses.push(data.uri)
      })
      return next
    })
    setEditModal(null)
    showToast('클래스를 추가했습니다')
  }, [showToast])

  const addObjectProperty = useCallback((data) => {
    setOntology(prev => {
      const next = cloneOntology(prev)
      next.objectProperties[data.uri] = {
        uri: data.uri,
        labels: data.labels,
        comments: data.comments,
        domains: data.domains,
        ranges: data.ranges,
        inverseOf: data.inverseOf,
        characteristics: data.characteristics,
        superProps: data.superProps ?? [],
      }
      data.domains.forEach(d => { if (next.classes[d]) next.classes[d].outObjProps.push(data.uri) })
      data.ranges.forEach(r  => { if (next.classes[r]) next.classes[r].inObjProps.push(data.uri) })
      return next
    })
    setEditModal(null)
    showToast('Object Property를 추가했습니다')
  }, [showToast])

  const addDataProperty = useCallback((data) => {
    setOntology(prev => {
      const next = cloneOntology(prev)
      next.dataProperties[data.uri] = {
        uri: data.uri,
        labels: data.labels,
        comments: data.comments,
        domains: data.domains,
        ranges: data.ranges,
        superProps: data.superProps ?? [],
      }
      data.domains.forEach(d => { if (next.classes[d]) next.classes[d].dataProps.push(data.uri) })
      return next
    })
    setEditModal(null)
    showToast('Data Property를 추가했습니다')
  }, [showToast])

  // Class 를 지울 때 instances: 'lift' 면 소속 인스턴스를 상위 Class 로 옮기고, 'remove' 면 다른 Class 가 없는 인스턴스를 지운다.
  // 다른 Class 에도 속한 인스턴스는 이 Class 만 뺀다. 하위 Class 는 지운 Class 의 상위 Class 밑으로 올린다.
  const deleteItem = useCallback((uri, type, opts = {}) => {
    if (type === 'instance') {
      setOntology(prev => ({ ...prev, ...removeInstance(prev, uri) }))
      setSelectedItem(null)
      showToast('인스턴스를 삭제했습니다')
      return
    }
    setOntology(prev => {
      let base = prev
      if (type === 'class') {
        const supers = prev.classes[uri]?.superClasses ?? []
        ;(prev.instancesOf[uri] ?? []).forEach(m => {
          const inst = base.instances[m]
          if (!inst) return
          const others = inst.types.filter(t => t !== uri)
          const keep = others.some(t => prev.classes[t])
          if (opts.instances === 'lift') base = { ...base, ...setInstanceTypes(base, m, [...new Set([...others, ...supers])]) }
          else if (opts.instances === 'remove' && !keep) base = { ...base, ...removeInstance(base, m) }
          else base = { ...base, ...setInstanceTypes(base, m, others) }
        })
      }
      const next = cloneOntology(base)

      if (type === 'class') {
        const cls = next.classes[uri]
        const supers = cls?.superClasses ?? []
        const subs = cls?.subClasses ?? []
        Object.values(next.classes).forEach(c => {
          c.superClasses = c.superClasses.filter(u => u !== uri)
          c.subClasses   = c.subClasses.filter(u => u !== uri)
        })
        // 하위 Class 를 한 단계 위로
        subs.forEach(sub => {
          const child = next.classes[sub]
          if (!child) return
          supers.forEach(sup => {
            if (!next.classes[sup] || child.superClasses.includes(sup)) return
            child.superClasses.push(sup)
            next.classes[sup].subClasses.push(sub)
          })
        })
        // Clean up property domains/ranges
        Object.values(next.objectProperties).forEach(p => {
          p.domains = p.domains.filter(u => u !== uri)
          p.ranges  = p.ranges.filter(u => u !== uri)
        })
        Object.values(next.dataProperties).forEach(p => {
          p.domains = p.domains.filter(u => u !== uri)
        })
        delete next.classes[uri]

      } else if (type === 'objectProperty') {
        const prop = next.objectProperties[uri]
        if (prop) {
          prop.domains.forEach(d => {
            if (next.classes[d]) next.classes[d].outObjProps = next.classes[d].outObjProps.filter(u => u !== uri)
          })
          prop.ranges.forEach(r => {
            if (next.classes[r]) next.classes[r].inObjProps = next.classes[r].inObjProps.filter(u => u !== uri)
          })
        }
        delete next.objectProperties[uri]
        Object.values(next.objectProperties).forEach(p => { p.superProps = (p.superProps ?? []).filter(u => u !== uri) })

      } else if (type === 'dataProperty') {
        const prop = next.dataProperties[uri]
        if (prop) {
          prop.domains.forEach(d => {
            if (next.classes[d]) next.classes[d].dataProps = next.classes[d].dataProps.filter(u => u !== uri)
          })
        }
        delete next.dataProperties[uri]
        Object.values(next.dataProperties).forEach(p => { p.superProps = (p.superProps ?? []).filter(u => u !== uri) })
      }

      return next
    })
    setSelectedItem(null)
    showToast(opts.instances === 'lift' ? '삭제하고 인스턴스를 상위 Class로 옮겼습니다'
      : opts.instances === 'remove' ? '인스턴스와 함께 삭제했습니다' : '삭제했습니다')
  }, [showToast])

  // 인스턴스의 이름·설명·값·관계를 고친다. 스키마는 그대로 두므로 그래프는 다시 그려지지 않는다.
  const updateInstance = useCallback((uri, next) => {
    setOntology(prev => ({ ...prev, ...applyInstanceEdit(prev, uri, next) }))
  }, [])

  const addInstance = useCallback((data) => {
    setOntology(prev => ({ ...prev, ...createInstance(prev, data) }))
    setEditModal(null)
    select({ type: 'instance', uri: data.uri })
    showToast('인스턴스를 추가했습니다')
  }, [showToast, select])

  const updateInstanceTypes = useCallback((uri, types) => {
    setOntology(prev => ({ ...prev, ...setInstanceTypes(prev, uri, types) }))
  }, [])

  const updateClass = useCallback((uri, data) => {
    setOntology(prev => {
      const next = cloneOntology(prev)
      const cls = next.classes[uri]
      if (!cls) return prev
      cls.labels   = data.labels
      cls.comments = data.comments
      cls.superClasses.forEach(sup => {
        if (next.classes[sup]) next.classes[sup].subClasses = next.classes[sup].subClasses.filter(u => u !== uri)
      })
      data.superClasses.forEach(sup => {
        if (next.classes[sup] && !next.classes[sup].subClasses.includes(uri)) next.classes[sup].subClasses.push(uri)
      })
      cls.superClasses = data.superClasses
      return next
    })
  }, [showToast])

  const updateObjectProperty = useCallback((uri, data) => {
    setOntology(prev => {
      const next = cloneOntology(prev)
      const prop = next.objectProperties[uri]
      if (!prop) return prev
      prop.labels          = data.labels
      prop.comments        = data.comments
      prop.inverseOf       = data.inverseOf
      prop.superProps      = data.superProps ?? prop.superProps ?? []
      prop.characteristics = data.characteristics
      prop.domains.forEach(d => {
        if (next.classes[d]) next.classes[d].outObjProps = next.classes[d].outObjProps.filter(u => u !== uri)
      })
      data.domains.forEach(d => {
        if (next.classes[d] && !next.classes[d].outObjProps.includes(uri)) next.classes[d].outObjProps.push(uri)
      })
      prop.domainUnions = growUnions(prop.domainUnions, prop.domains, data.domains)
      prop.domains = data.domains
      prop.ranges.forEach(r => {
        if (next.classes[r]) next.classes[r].inObjProps = next.classes[r].inObjProps.filter(u => u !== uri)
      })
      data.ranges.forEach(r => {
        if (next.classes[r] && !next.classes[r].inObjProps.includes(uri)) next.classes[r].inObjProps.push(uri)
      })
      prop.rangeUnions = growUnions(prop.rangeUnions, prop.ranges, data.ranges)
      prop.ranges = data.ranges
      return next
    })
  }, [showToast])

  const updateDataProperty = useCallback((uri, data) => {
    setOntology(prev => {
      const next = cloneOntology(prev)
      const prop = next.dataProperties[uri]
      if (!prop) return prev
      prop.labels   = data.labels
      prop.comments = data.comments
      prop.domains.forEach(d => {
        if (next.classes[d]) next.classes[d].dataProps = next.classes[d].dataProps.filter(u => u !== uri)
      })
      data.domains.forEach(d => {
        if (next.classes[d] && !next.classes[d].dataProps.includes(uri)) next.classes[d].dataProps.push(uri)
      })
      prop.domainUnions = growUnions(prop.domainUnions, prop.domains, data.domains)
      prop.rangeUnions  = growUnions(prop.rangeUnions, prop.ranges, data.ranges)
      prop.domains = data.domains
      prop.ranges  = data.ranges
      prop.superProps = data.superProps ?? prop.superProps ?? []
      return next
    })
  }, [showToast])

  // 드래그로 Class의 위치를 옮긴다. fromParent 자리만 toParent로 바꾼다(null이면 최상위).
  const moveClass = useCallback((uri, fromParent, toParent, kind = 'class') => {
    const item = kind === 'class' ? ontology?.classes[uri]
      : kind === 'objectProperty' ? ontology?.objectProperties[uri] : ontology?.dataProperties[uri]
    if (!item) return
    const current = kind === 'class' ? item.superClasses : (item.superProps ?? [])
    const kept = current.filter(s => s !== fromParent && s !== toParent)
    const hadFrom = fromParent && current.includes(fromParent)
    let supers
    if (toParent === null) supers = kept
    else if (hadFrom) supers = current.map(s => s === fromParent ? toParent : s).filter((s, i, a) => a.indexOf(s) === i)
    else supers = [...kept, toParent]
    if (kind === 'class') updateClass(uri, { labels: item.labels, comments: item.comments, superClasses: supers })
    else if (kind === 'objectProperty') updateObjectProperty(uri, { ...item, superProps: supers })
    else updateDataProperty(uri, { ...item, superProps: supers })
    const noun = kind === 'class' ? 'Class' : 'Property'
    showToast(toParent === null ? `최상위 ${noun}로 옮겼습니다` : `${noun} 위치를 옮겼습니다`)
  }, [ontology, updateClass, updateObjectProperty, updateDataProperty, showToast])

  // 사이드바에서 이름만 빠르게 고친다. 지금 보고 있는 언어의 이름을 바꾼다.
  const renameClass = useCallback((uri, name) => {
    const cls = ontology?.classes[uri]
    const value = name.trim()
    if (!cls || !value) return
    updateClass(uri, { labels: relabel(cls.labels, lang, value), comments: cls.comments, superClasses: cls.superClasses })
  }, [ontology, lang, updateClass])

  const renameProperty = useCallback((uri, type, name) => {
    const value = name.trim()
    const prop = (type === 'objectProperty' ? ontology?.objectProperties : ontology?.dataProperties)?.[uri]
    if (!prop || !value) return
    const data = { ...prop, labels: relabel(prop.labels, lang, value) }
    if (type === 'objectProperty') updateObjectProperty(uri, data)
    else updateDataProperty(uri, data)
  }, [ontology, lang, updateObjectProperty, updateDataProperty])

  const renameInstance = useCallback((uri, name) => {
    const value = name.trim()
    const inst = ontology?.instances[uri]
    if (!inst || !value) return
    const model = editModel(inst)
    updateInstance(uri, { ...model, labels: relabel(model.labels, lang, value) })
  }, [ontology, lang, updateInstance])

  const handleAdd = useCallback((type, opts) => {
    // 인스턴스는 지금 고른 Class(또는 고른 인스턴스의 Class)를 기본값으로 한다.
    let defaultClass
    if (type === 'instance' && selectedItem) {
      defaultClass = selectedItem.type === 'class' ? selectedItem.uri
        : selectedItem.type === 'instance' ? ontology?.instances[selectedItem.uri]?.types.find(t => ontology.classes[t])
        : undefined
    }
    setEditModal({ mode: 'add', type, defaultClass, defaultSuper: opts?.superClass })
  }, [selectedItem, ontology])

  // 패널 안에서 Class·속성을 바로 고친다.
  const updateSchema = useCallback((type, uri, data) => {
    if (type === 'class')               updateClass(uri, data)
    else if (type === 'objectProperty') updateObjectProperty(uri, data)
    else if (type === 'dataProperty')   updateDataProperty(uri, data)
  }, [updateClass, updateObjectProperty, updateDataProperty])

  const handleModalSubmit = useCallback((data) => {
    const { type } = editModal
    if (type === 'instance')            addInstance(data)
    else if (type === 'class')          addClass(data)
    else if (type === 'objectProperty') addObjectProperty(data)
    else if (type === 'dataProperty')   addDataProperty(data)
  }, [editModal, addInstance, addClass, addObjectProperty, addDataProperty])

  // ── Export ────────────────────────────────────────────────
  const exportTTL = useCallback(() => {
    if (!ontology) return
    const text = serializeToTTL(ontology)
    const blob = new Blob([text], { type: 'text/turtle;charset=utf-8' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = fileName
      ? fileName.replace(/\.(ttl|owl|n3)$/i, '_edited.ttl')
      : 'ontology_edited.ttl'
    a.click()
    URL.revokeObjectURL(url)
    setDirty(false)
    showToast('TTL 파일로 내보냈습니다')
  }, [ontology, fileName, showToast])

  const availableLangs = useMemo(
    () => ontology ? getAvailableLangs(ontology) : new Set(),
    [ontology]
  )

  const detailVisible = detailOpen && !!ontology && !!selectedItem

  // 전체화면: 브라우저 창 안에서 상단바와 목록을 숨기고 그래프와 상세만 남긴다.
  const toggleFullscreen = useCallback(() => setFullscreen(v => !v), [])

  const layoutClassName = [
    'layout',
    !sidebarOpen && 'sidebar-collapsed',
    isMobile     && 'layout--mobile',
    isResizing   && 'layout--resizing',
  ].filter(Boolean).join(' ')

  const layoutStyle = useMemo(() => isMobile ? {} : ({
    gridTemplateColumns: [sidebarOpen ? `${sidebarWidth}px` : '0px', '1px', 'minmax(0, 1fr)'].join(' '),
    // 최소 너비 밑으로 당기는 중(닫힘 판정 구간)에는 옅어지게 해서
    // "더 당기면 닫힌다"는 신호를 준다
    '--sidebar-fade': sidebarWidth < SIDEBAR_MIN ? Math.max(0.2, sidebarWidth / SIDEBAR_MIN) : 1,
    transition: isResizing ? 'none' : 'grid-template-columns 0.26s cubic-bezier(0.4,0,0.2,1)',
  }), [isMobile, sidebarOpen, sidebarWidth, isResizing])

  return (
    <div
      className={['app-root', fullscreen && 'app-root--full', editMode && 'app-root--editing'].filter(Boolean).join(' ')}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <Header
        ontology={ontology}
        fileName={fileName}
        onFileLoad={handleFileLoad}
        onOpenOverview={openOverview}
        overviewOpen={detailVisible && selectedItem?.type === 'ontology'}
        onExport={exportTTL}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen(v => !v)}
        canEdit={!isMobile}
        editMode={editMode}
        onStartEdit={startEdit}
        onFinishEdit={finishEdit}
        onCancelEdit={cancelEdit}
      />

      <div className={layoutClassName} style={layoutStyle}>
        <Sidebar
          ontology={ontology}
          selectedItem={selectedItem}
          onSelectClass={handleSelectClass}
          onSelectProperty={handleSelectProperty}
          lang={lang}
          onAdd={editMode ? handleAdd : undefined}
          onAddSub={editMode ? ((uri, kind = 'class') => handleAdd(kind, { superClass: uri })) : undefined}
          onMoveClass={editMode ? moveClass : undefined}
          onRenameClass={editMode ? renameClass : undefined}
          onRenameProperty={editMode ? renameProperty : undefined}
          onRenameInstance={editMode ? renameInstance : undefined}
          onDeleteItem={editMode ? deleteItem : undefined}
          onRenameBlocked={() => showToast('English(en) 표시에서는 URI 이름이 보입니다. 언어를 바꾼 뒤 수정하거나 오른쪽 패널에서 수정하세요')}
          onSelectInstance={handleSelectInstance}
        />

        {isMobile && sidebarOpen && <div className="drawer-backdrop" onClick={() => setSidebarOpen(false)} />}

        <div className="panel-sep" onMouseDown={sidebarOpen ? e => startResize('sidebar', e) : undefined} />

        <div className="workspace">
          <GraphView
            ontology={ontology}
            selectedItem={selectedItem}
            onSelectClass={handleGraphSelectClass}
            onSelectProperty={handleGraphSelectProperty}
            onSelectInstance={handleGraphSelectInstance}
            onClearSelection={closeDetail}
            onReset={clearSelection}
            detailVisible={detailVisible}
            showToast={showToast}
            lang={lang}
            onLangChange={setLang}
            availableLangs={availableLangs}
            fullscreen={fullscreen}
            onToggleFullscreen={toggleFullscreen}
          />

          {detailVisible && (
            <aside
              className="detail-dock"
              style={{
                width: detailWidth,
                opacity: detailWidth < DETAIL_MIN ? Math.max(0.2, detailWidth / DETAIL_MIN) : 1,
              }}
            >
              <div className="detail-resizer" onMouseDown={e => startResize('detail', e)} />
              <div className="sheet-grip" onTouchStart={onGripStart} onTouchMove={onGripMove} onClick={closeDetail}><span /></div>
              <DetailPanel
                ontology={ontology}
                selectedItem={selectedItem}
                onSelectClass={handleSelectClass}
                onSelectProperty={handleSelectProperty}
                onSelectInstance={handleSelectInstance}
                showToast={showToast}
                lang={lang}
                onDelete={editMode ? deleteItem : undefined}
                onUpdateInstance={editMode ? updateInstance : undefined}
                onUpdateTypes={editMode ? updateInstanceTypes : undefined}
                onUpdateSchema={editMode ? updateSchema : undefined}
                onClose={closeDetail}
                fileName={fileName}
                onUpdatePrefixes={editMode ? updatePrefixes : undefined}
              />
            </aside>
          )}
        </div>
      </div>

      {editModal && ontology && (
        <EditModal
          mode={editModal.mode}
          type={editModal.type}
          uri={editModal.uri}
          defaultClass={editModal.defaultClass}
          defaultSuper={editModal.defaultSuper}
          ontology={ontology}
          lang={lang}
          onSubmit={handleModalSubmit}
          onClose={() => setEditModal(null)}
        />
      )}

      {isDragging && (
        <div className="drop-overlay">
          <div className="drop-overlay-inner">
            <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
              <path d="M24 8v24M14 22l10-14 10 14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M8 36h32" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity=".5"/>
              <path d="M8 42h32" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".25"/>
            </svg>
            <p>파일을 놓아주세요</p>
            <span>.ttl · .owl · .n3</span>
          </div>
        </div>
      )}

      {parseError && (
        <div className="parse-error">⚠️ {parseError}</div>
      )}

      <div className={`toast${toast.visible ? ' visible' : ''}`}>{toast.msg}</div>
    </div>
  )
}
