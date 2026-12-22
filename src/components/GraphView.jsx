import { useRef, useEffect, useLayoutEffect, useCallback, useState, useMemo } from 'react'
import cytoscape from 'cytoscape'
import fcose from 'cytoscape-fcose'
import { getDisplayName, shorten, localName } from '../utils/ttlParser'
import ScopeMenu from './ScopeMenu'

cytoscape.use(fcose)

const LAYOUTS = ['fcose', 'breadthfirst', 'circle', 'grid']

// subClassOf 는 짧게, 관계 간선은 길게 두어 상하위 묶음이 뭉쳐 보이게 한다.
const FCOSE_OPTIONS = {
  quality: 'proof',
  numIter: 2500,
  nodeRepulsion: 15000,
  nodeSeparation: 100,
  idealEdgeLength: edge => (edge.hasClass('subclass') ? 100 : 180),
}

const PALETTE = [
  { bg: '#EEF2FF', border: '#6366F1' },
  { bg: '#ECFDF5', border: '#059669' },
  { bg: '#FFFBEB', border: '#D97706' },
  { bg: '#FEF2F2', border: '#DC2626' },
  { bg: '#F5F3FF', border: '#7C3AED' },
  { bg: '#ECFEFF', border: '#0891B2' },
  { bg: '#FDF4FF', border: '#C026D3' },
  { bg: '#FFF7ED', border: '#EA580C' },
  { bg: '#F7FEE7', border: '#65A30D' },
  { bg: '#F0F9FF', border: '#0284C7' },
]

const COLOR_MODES = ['none', 'root', 'tree']
const COLOR_MODE_INFO = {
  none: { label: '없음',      desc: '모두 같은 색' },
  root: { label: '루트별', desc: '최상위 클래스마다 한 가지 색' },
  tree: { label: '트리별', desc: '하위가 루트 색을 이어받음' },
}
const LAYOUT_INFO = {
  fcose:        { label: '자동',   desc: '관계에 맞춰 자동 정렬' },
  breadthfirst: { label: '계층형', desc: '상위에서 하위 순으로 정렬' },
  circle:       { label: '원형',   desc: '원 모양으로 정렬' },
  grid:         { label: '격자',   desc: '바둑판 모양으로 정렬' },
}

// 이름 표시 방식. EN / KO 는 데이터에 해당 언어 라벨이 없어도 항상 노출한다.
// (라벨이 없으면 getDisplayName 이 무태그 라벨 → URI 순으로 폴백)
const LANG_INFO = {
  en: { label: '영문', desc: '클래스/속성 이름 그대로' },
  ko: { label: '한글', desc: '한글 라벨로 표시' },
}
const langInfo = code => LANG_INFO[code] ?? { label: code.toUpperCase(), desc: `${code.toUpperCase()} 라벨로 표시` }
function sortedLangCodes(langs) {
  const rank = c => (c === 'en' ? 0 : c === 'ko' ? 1 : 2)
  return [...new Set(['en', 'ko', ...langs])].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

// 그래프의 모양을 정하는 연결(Class 상하위, 속성의 Domain/Range)이 같은지. 이름·설명이 달라도 같다고 본다.
function sameList(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i])
}
function sameStructure(a, b) {
  if (a.origin !== b.origin) return false
  const same = (x, y, pick) => {
    const keys = Object.keys(x)
    return keys.length === Object.keys(y).length && keys.every(k => y[k] && pick(x[k]).every((l, i) => sameList(l, pick(y[k])[i])))
  }
  return same(a.classes, b.classes, c => [c.superClasses]) &&
         same(a.objectProperties, b.objectProperties, p => [p.domains, p.ranges]) &&
         same(a.dataProperties, b.dataProperties, p => [p.domains, p.ranges])
}

// 16px 선 아이콘
const ICON_PATHS = {
  fit:     'M2 6V3a1 1 0 0 1 1-1h3 M10 2h3a1 1 0 0 1 1 1v3 M14 10v3a1 1 0 0 1-1 1h-3 M6 14H3a1 1 0 0 1-1-1v-3',
  relayout:'M13.5 5.5A6 6 0 0 0 3.2 4.3 M2.5 2v2.5H5 M2.5 10.5a6 6 0 0 0 10.3 1.2 M13.5 14v-2.5H11',
  reset:   'M3 8a5 5 0 1 0 1.6-3.7 M3 2.5v3h3',
  layout:  'M3 3h4v4H3z M9 3h4v4H9z M3 9h4v4H3z M11 9v4 M9 11h4',
  palette: 'M8 2a6 6 0 1 0 0 12c1 0 1.5-.7 1.2-1.5-.3-.8.2-1.5 1-1.5H12a2 2 0 0 0 2-2A6 6 0 0 0 8 2z M5.5 7.5h.01 M8 5.5h.01 M10.5 7.5h.01',
  graph:   'M4 4a1.5 1.5 0 1 0 0-.01 M12 4a1.5 1.5 0 1 0 0-.01 M8 12a1.5 1.5 0 1 0 0-.01 M5.3 4.8l1.9 5.9 M10.7 4.8L8.8 10.7 M5.5 4h5',
  check:   'M3.5 8.5l3 3 6-7',
  instance: 'M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z M8 2v1.5 M8 12.5V14 M2 8h1.5 M12.5 8H14',
  text:    'M3 4.5V3h10v1.5 M8 3v10 M6 13h4',
  info:    'M8 6.5v7 M8 2.8h.01',
  chevron: 'M10 3.5L5.5 8l4.5 4.5',
  plus:    'M8 3.5v9 M3.5 8h9',
  minus:   'M3.5 8h9',
  expand:  'M9.5 2.5h4v4 M13.5 2.5L9.5 6.5 M6.5 13.5h-4v-4 M2.5 13.5l4-4',
  shrink:  'M13.5 6.5h-4v-4 M9.5 6.5l4-4 M2.5 9.5h4v4 M6.5 9.5l-4 4',
}
function Icon({ name, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor"
         strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATHS[name]} />
    </svg>
  )
}
const DEFAULT_STYLE = { bg: '#FFFFFF', border: '#10B981' }
const BESIDE_GAP = 260 // 이어지지 않는 항목을 더할 때 기존 그래프와 띄우는 거리
const FULL_PAGE_SIZE = 5  // 전체 그래프에서 인스턴스를 켤 때 Class 마다 붙이는 수
const RING_X = 105, RING_Y = 80 // 그때 Class 둘레에 인스턴스를 놓는 타원의 반지름
const TOUCH = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
const MOBILE_MIN_ZOOM = 0.55 // 폰에서 포커스를 옮길 때 이보다 작게 줄이지 않는다
const PAGE_SIZE = 8       // 한 번에 펼치는 이웃 수. 더 있으면 "+N" 더보기 노드로 남긴다.
const MORE_SIZE = 30
const INSTANCE_SIZE = 20
const DATATYPE_SIZE = 24
const BOX_W = 100         // 노드(라벨 포함) 사이 최소 간격. 이보다 가까우면 겹친 것으로 본다.
const BOX_H = 68
const BASE_OWNER = '__base__'      // 최초 뷰(선택/전체 그래프)에서 그려진 요소의 소유자

// ── 모션 ─────────────────────────────────────────────────────
const MOTION = (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) ? 0 : 1
const NODE_SIZE   = 34
const FOCUS_SIZE  = 44
const OVERSHOOT   = 'cubic-bezier(0.34, 1.56, 0.64, 1)' // 살짝 넘쳤다 돌아오는 스프링 느낌
const SOFT_OUT    = 'ease-out-cubic'
const DIM_OPACITY = 0.4

const CY_STYLE = [
  {
    selector: 'node',
    style: {
      'background-color': 'data(bgColor)',
      'border-width': 2,
      'border-color': 'data(borderColor)',
      'label': ele => {
        const hidden = ele.data('hidden')
        return hidden > 0 ? `${ele.data('label')}  (+${hidden})` : ele.data('label')
      },
      'color': '#566080',
      'text-valign': 'bottom',
      'text-margin-y': 8,
      'font-size': 10,
      'font-family': 'Segoe UI, system-ui, sans-serif',
      'width': 34,
      'height': 34,
      'text-wrap': 'wrap',
      'text-max-width': 85,
    },
  },
  {
    selector: 'node.focus',
    style: {
      'background-color': '#EEF0FE',
      'border-color': '#6366F1',
      'border-width': 3,
      'color': '#19213A',
      'font-weight': 'bold',
      'width': 44,
      'height': 44,
    },
  },
  {
    selector: 'node.instance',
    style: {
      'width': INSTANCE_SIZE,
      'height': INSTANCE_SIZE,
      'background-color': '#38BDF8',
      'border-color': '#0284C7',
      'border-width': 1.5,
      'font-size': 9,
    },
  },
  {
    selector: 'node.instance.focus',
    style: { 'width': 30, 'height': 30, 'background-color': '#0EA5E9', 'border-color': '#6366F1', 'border-width': 4 },
  },
  {
    // 자료형(xsd:float 등)은 Class 가 아니므로 네모로 구분한다.
    selector: 'node.datatype',
    style: {
      'shape': 'round-rectangle',
      'width': DATATYPE_SIZE,
      'height': DATATYPE_SIZE,
      'background-color': '#E0F2FE',
      'border-color': '#0369A1',
      'border-width': 1.5,
      'color': '#0369A1',
    },
  },
  {
    selector: 'node.more',
    style: {
      'width': MORE_SIZE,
      'height': MORE_SIZE,
      'background-color': '#DFE1FC',
      'border-width': 0,
      'color': '#4F52D4',
      'font-weight': 'bold',
      'font-size': 11,
      'text-valign': 'center',
      'text-margin-y': 0,
      'text-wrap': 'none',
    },
  },
  { selector: 'node.dim', style: { opacity: DIM_OPACITY } },
  { selector: 'edge.dim', style: { opacity: 0.25 } },
  // 포커스 전환 시에만 붙였다 떼는 클래스: 스폰/이동 애니메이션과 충돌하지 않도록 평소엔 transition 이 없다.
  {
    selector: '.fade',
    style: {
      'transition-property': 'opacity, background-color, border-color, border-width, color',
      'transition-duration': '0.35s',
      'transition-timing-function': 'ease-out',
    },
  },
  {
    selector: 'node.expanded',
    style: {
      'border-style': 'double',
      'border-width': 5,
    },
  },
  {
    selector: 'edge',
    style: {
      'width': 2,
      'line-color': '#F59E0B',
      'target-arrow-color': '#F59E0B',
      'target-arrow-shape': 'triangle',
      'target-arrow-size': 8,
      'curve-style': 'bezier',
      'label': 'data(label)',
      'font-size': 9,
      'font-family': 'Segoe UI, system-ui, sans-serif',
      'color': '#B45309',
      'text-background-color': '#EDF1FA',
      'text-background-opacity': 0.9,
      'text-background-padding': '3px',
      'text-rotation': 'autorotate',
    },
  },
  {
    selector: 'edge.subclass',
    style: {
      'line-color': '#CDD4ED',
      'target-arrow-color': '#CDD4ED',
      'target-arrow-size': 7,
      'line-style': 'dashed',
      'line-dash-pattern': [4, 3],
      'label': 'subClassOf',
      'color': '#99A3BE',
      'font-size': 9,
    },
  },
  {
    selector: 'edge.type',
    style: {
      'width': 1.2,
      'line-color': '#9DD5F3',
      'line-style': 'dotted',
      'target-arrow-color': '#9DD5F3',
      'target-arrow-size': 6,
      'label': '',
    },
  },
  {
    // Object Property 로 선언하지 않은 술어로 이어진 인스턴스 (출처 등)
    selector: 'edge.link',
    style: { 'line-color': '#B8C0D8', 'target-arrow-color': '#B8C0D8', 'color': '#7A84A3' },
  },
  {
    selector: 'edge.data',
    style: { 'line-color': '#2B87BF', 'target-arrow-color': '#2B87BF', 'color': '#0369A1' },
  },
  {
    selector: 'edge.more-edge',
    style: {
      'width': 1.5,
      'line-style': 'dotted',
      'line-color': '#99A3BE',
      'target-arrow-shape': 'none',
      'label': '',
    },
  },
]

function findRoots(ont) {
  return Object.values(ont.classes).filter(cls =>
    cls.superClasses.length === 0 ||
    cls.superClasses.every(sup => !ont.classes[sup])
  )
}

function buildColorMap(ont, mode) {
  if (!ont || mode === 'none') return { map: new Map(), roots: [] }

  const roots = findRoots(ont)

  if (mode === 'root') {
    const map = new Map()
    roots.forEach((root, i) => map.set(root.uri, PALETTE[i % PALETTE.length]))
    return { map, roots }
  }

  // tree: BFS from each root, first assignment wins
  const map = new Map()
  roots.forEach((root, i) => {
    const color = PALETTE[i % PALETTE.length]
    const queue = [root.uri]
    const visited = new Set()
    while (queue.length) {
      const uri = queue.shift()
      if (visited.has(uri)) continue
      visited.add(uri)
      if (!map.has(uri)) map.set(uri, color)
      const cls = ont.classes[uri]
      if (cls) cls.subClasses.forEach(sub => queue.push(sub))
    }
  })
  return { map, roots }
}

// 계층형 정렬: 상하위(subClassOf, 인스턴스의 type) 간선만 따라 루트를 맨 위에 두고 아래로 쌓는다.
// 상위가 없는 노드가 루트이고, 상위가 여럿이면 가장 깊은 상위 아래에 놓는다. 부모는 자식들의 가운데에 선다.
// (cytoscape 의 breadthfirst 는 간선 방향이 하위→상위라 루트를 거꾸로 잡고, 속성 간선도 깊이에 섞여 쓰지 않는다.)
const TREE_GAP_X = 130
const TREE_GAP_Y = 140

function hierarchyPositions(nodes) {
  const parentsOf = new Map()
  nodes.forEach(n => {
    parentsOf.set(n.id(), n.outgoers('edge.subclass, edge.type').targets().intersection(nodes).map(p => p.id()).filter(id => id !== n.id()))
  })

  // 깊이: 가장 깊은 상위보다 한 칸 아래. 순환이 있어도 멈추도록 방문 중인 노드는 건너뛴다.
  const depth = new Map(), busy = new Set()
  const depthOf = id => {
    if (depth.has(id)) return depth.get(id)
    if (busy.has(id)) return 0
    busy.add(id)
    const d = parentsOf.get(id).reduce((m, p) => Math.max(m, depthOf(p) + 1), 0)
    busy.delete(id)
    depth.set(id, d)
    return d
  }
  nodes.forEach(n => depthOf(n.id()))

  // 대표 부모(가장 깊은 상위) 아래로 트리를 만든다.
  const kids = new Map(), roots = []
  const order = nodes.map(n => n.id()).sort((a, b) => a.localeCompare(b))
  order.forEach(id => {
    const ps = parentsOf.get(id)
    if (!ps.length) { roots.push(id); return }
    const main = ps.reduce((best, p) => (depth.get(p) > depth.get(best) ? p : best), ps[0])
    if (!kids.has(main)) kids.set(main, [])
    kids.get(main).push(id)
  })

  const pos = new Map(), placed = new Set()
  let slot = 0
  const place = id => {
    if (placed.has(id)) return pos.get(id).x
    placed.add(id)
    const cs = (kids.get(id) ?? []).filter(c => !placed.has(c))
    let x
    if (!cs.length) x = slot++ * TREE_GAP_X
    else { const xs = cs.map(place); x = (xs[0] + xs[xs.length - 1]) / 2 }
    pos.set(id, { x, y: depth.get(id) * TREE_GAP_Y })
    return x
  }
  roots.forEach(place)
  order.forEach(id => { if (!placed.has(id)) place(id) })  // 순환에 갇힌 노드
  return pos
}

// 계층형에서 같은 줄(깊이)의 두 노드를 잇는 관계선은 직선이면 사이 노드를 가로지르거나 노드에 붙어 보이지 않는다.
// 이런 선만 위로 휘어 올려 노드 위를 지나게 하고, 그 밖의 선은 기본 모양으로 되돌린다. tree 가 없으면 모두 되돌린다.
function arcSameRowEdges(cy, tree) {
  const CURVE = 'curve-style control-point-distances control-point-weights'
  cy.batch(() => {
    const auto = cy.edges().filter(e => !e.scratch('bent'))   // 사용자가 직접 휜 선은 건드리지 않는다
    auto.removeStyle(CURVE)
    if (!tree) return
    auto.not('.subclass, .type').forEach(e => {
      const a = tree.get(e.source().id()) ?? e.source().position()
      const b = tree.get(e.target().id()) ?? e.target().position()
      if (Math.abs(a.y - b.y) > 1 || a.x === b.x) return
      const span = Math.abs(a.x - b.x)
      const lift = Math.min(Math.max(span * 0.35, 50), 240)
      // 왼쪽→오른쪽 선은 음수가 위쪽이다. 반대 방향이면 부호를 뒤집어 항상 위로 휘게 한다.
      e.style({
        'curve-style': 'unbundled-bezier',
        'control-point-distances': [a.x < b.x ? -lift : lift],
        'control-point-weights': [0.5],
      })
    })
  })
}

export default function GraphView({ ontology, selectedItem, onSelectClass, onSelectProperty, onSelectInstance, onClearSelection, onReset, detailVisible, showToast, lang, onLangChange, availableLangs, fullscreen, onToggleFullscreen }) {
  const containerRef        = useRef(null)
  const containerSizeRef    = useRef(null)
  const keepTimerRef        = useRef(null)
  const containerLeftRef    = useRef(null)
  const cyRef               = useRef(null)
  const layoutIdx           = useRef(0)
  const bendMovedRef        = useRef(false)
  const ontologyRef         = useRef(ontology)
  const langRef             = useRef(lang)
  const onSelectPropertyRef = useRef(onSelectProperty)
  const showToastRef        = useRef(showToast)
  const detailVisibleRef    = useRef(detailVisible)
  const onClearSelectionRef = useRef(onClearSelection)
  const selectedUriRef      = useRef(null)   // 확장/접기 버튼을 붙일 노드
  const highlightRef        = useRef(null) // 고른 속성의 노드·간선 id
  const ownersRef           = useRef(new Map())      // 요소 id -> 그 요소를 필요로 하는 확장 노드 uri 집합
  const expansionsRef       = useRef(new Map())      // 확장된 노드 uri -> 그 확장이 필요로 하는 요소 id 집합
  const pendingExpandRef    = useRef(null)           // 대량 확장 재확인 대기 중인 노드
  const hoveredRef          = useRef(null)           // 마우스가 올라간 노드
  const busyRef             = useRef(false)          // 확장/접기 애니메이션 진행 중
  const genRef              = useRef(0)              // 그래프가 새로 그려질 때마다 증가: 늦게 도착한 타이머 무효화용
  const fadeTimerRef        = useRef(null)

  const [colorMode, setColorMode]                       = useState('none')
  const [curLayout, setCurLayout]                       = useState(LAYOUTS[0])
  const [infoOpen, setInfoOpen]                         = useState(false)
  const [barShown, setBarShown]                         = useState(false)
  const barTimerRef                                     = useRef(null)
  const showBar = () => { clearTimeout(barTimerRef.current); setBarShown(true) }
  const hideBar = (delay) => {
    clearTimeout(barTimerRef.current)
    barTimerRef.current = setTimeout(() => setBarShown(false), delay)
  }
  const [openMenu, setOpenMenu]                         = useState(null) // 'layout' | 'color' | null
  const toolbarRef                                      = useRef(null)
  const legendRef                                       = useRef(null)
  const [actionNode, setActionNode]                     = useState(null)
  const [pointedId, setPointedId]                       = useState(null) // 마우스가 올라간 노드 (확장/접기 버튼 표시용)
  const pointTimerRef                                   = useRef(null)
  const [scopeMenu, setScopeMenu]                       = useState(null)
  const scopeRef                                        = useRef(new Map()) // 우클릭으로 범위를 정한 노드 → 끈 항목
  const [hasGraph, setHasGraph]                         = useState(false)
  const [showInstances, setShowInstances]               = useState(true)
  const showInstancesRef                                = useRef(true)
  const restoreInstancesRef                             = useRef(false)
  const fullViewRef                                     = useRef(false) // 지금 그래프가 전체 그래프인지
  const spreadRef                                       = useRef(null)  // 인스턴스 자리를 내려고 Class 를 옮긴 거리
  const hasInstances = !!ontology && Object.keys(ontology.instances).length > 0
  const hasDataProps = !!ontology && Object.keys(ontology.dataProperties).length > 0

  useEffect(() => { ontologyRef.current = ontology }, [ontology])
  useEffect(() => { langRef.current = lang }, [lang])
  useEffect(() => { onSelectPropertyRef.current = onSelectProperty }, [onSelectProperty])
  useEffect(() => { showToastRef.current = showToast }, [showToast])
  useEffect(() => { detailVisibleRef.current = detailVisible }, [detailVisible])
  useEffect(() => { onClearSelectionRef.current = onClearSelection }, [onClearSelection])

  const { map: colorMap } = useMemo(
    () => buildColorMap(ontology, colorMode),
    [ontology, colorMode]
  )
  const colorMapRef = useRef(colorMap)
  useEffect(() => { colorMapRef.current = colorMap }, [colorMap])

  // ── 도구 패널의 열린 메뉴: 바깥 클릭/Esc 로 닫기 ──────────────
  useEffect(() => {
    if (!openMenu) return
    const onDown = e => { if (!toolbarRef.current?.contains(e.target)) setOpenMenu(null) }
    const onKey  = e => { if (e.key === 'Escape') setOpenMenu(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [openMenu])

  // ── 범례의 정보(i) 팝오버: 바깥 클릭/Esc 로 닫기 ────────────────
  useEffect(() => {
    if (!infoOpen) return
    const onDown = e => { if (!legendRef.current?.contains(e.target)) setInfoOpen(false) }
    const onKey  = e => { if (e.key === 'Escape') setInfoOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [infoOpen])

  // ── Cytoscape 초기화 ──────────────────────────────────────
  useLayoutEffect(() => {
    if (!containerRef.current) return

    const cy = cytoscape({
      container: containerRef.current,
      style: CY_STYLE,
      layout: { name: 'preset' },
      boxSelectionEnabled: false, // 선을 끌 때 드래그 영역 상자가 생기지 않게 (선택은 클릭으로만 한다)
      userZoomingEnabled: false, // 휠/트랙패드 줌은 아래 커스텀 핸들러가 담당
      minZoom: 0.05,
      maxZoom: 5,
    })
    cyRef.current = cy

    // 트랙패드는 제스처 속도에 따라 이벤트당 deltaY 편차가 커서(특히 핀치줌은
    // wheel+ctrlKey로 합성되어 순간적으로 큰 delta가 튐), 기본 wheelSensitivity만으로는
    // 작은 움직임에도 화면이 과도하게 확대/축소됨. delta를 클램핑하고 지수 함수로
    // 완만하게 줌을 적용해 입력 장치에 관계없이 일정한 체감 속도를 유지한다.
    const WHEEL_ZOOM_DELTA_CLAMP = 40
    const WHEEL_ZOOM_SENSITIVITY = 0.0015
    const container = containerRef.current

    const handleWheel = (e) => {
      e.preventDefault()
      const target = cyRef.current
      if (!target) return

      let delta = e.deltaY
      if (e.deltaMode === 1) delta *= 16
      else if (e.deltaMode === 2) delta *= container.clientHeight

      delta = Math.max(-WHEEL_ZOOM_DELTA_CLAMP, Math.min(WHEEL_ZOOM_DELTA_CLAMP, delta))

      const factor = Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY)
      const newZoom = Math.min(
        target.maxZoom(),
        Math.max(target.minZoom(), target.zoom() * factor)
      )

      const rect = container.getBoundingClientRect()
      target.zoom({
        level: newZoom,
        renderedPosition: { x: e.clientX - rect.left, y: e.clientY - rect.top },
      })
    }
    container.addEventListener('wheel', handleWheel, { passive: false })

    // 두 손가락 모으기/벌리기: 확대·축소하면서 손가락 가운데 점을 따라 화면도 함께 옮긴다.
    // 둘째 손가락이 도구 버튼 위에 놓여도 받도록 그래프 영역 전체에서 듣는다.
    const stage = container.parentElement
    let pinch = null
    const touchMid = (e, rect) => ({
      x: (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left,
      y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top,
      d: Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY),
    })
    const pinchStart = (e) => {
      if (e.touches.length !== 2 || !cyRef.current) return
      const t = touchMid(e, container.getBoundingClientRect())
      const c = cyRef.current
      c.stop()
      c.userPanningEnabled(false)
      pinch = { d: t.d || 1, mid: t, zoom: c.zoom(), pan: { ...c.pan() } }
    }
    const pinchMove = (e) => {
      const c = cyRef.current
      if (!pinch || e.touches.length !== 2 || !c) return
      e.preventDefault()
      const t = touchMid(e, container.getBoundingClientRect())
      const zoom = Math.min(c.maxZoom(), Math.max(c.minZoom(), pinch.zoom * (t.d / pinch.d)))
      const mx = (pinch.mid.x - pinch.pan.x) / pinch.zoom
      const my = (pinch.mid.y - pinch.pan.y) / pinch.zoom
      c.viewport({ zoom, pan: { x: t.x - mx * zoom, y: t.y - my * zoom } })
    }
    const pinchEnd = (e) => {
      if (!pinch || e.touches.length >= 2) return
      pinch = null
      cyRef.current?.userPanningEnabled(true)
    }
    stage.addEventListener('touchstart', pinchStart, { passive: true, capture: true })
    stage.addEventListener('touchmove', pinchMove, { passive: false, capture: true })
    stage.addEventListener('touchend', pinchEnd, { capture: true })
    stage.addEventListener('touchcancel', pinchEnd, { capture: true })

    // 클릭은 선택(상세 보기), 더블클릭은 펼치기/접기. "+N" 은 버튼이라 한 번에 펼친다.
    cy.on('tap', 'node', e => {
      const id = e.target.id()
      if (e.target.data('isMore')) {
        if (!busyRef.current) expandNode(e.target.data('parentUri'))
        return
      }
      if (!isEntity(ontologyRef.current, id)) return
      if (busyRef.current) return // 애니메이션 중의 연타는 무시

      selectedUriRef.current = id
      highlightRef.current = null
      e.target.stop() // 눌림 반동이 이전 크기로 되돌아가려 하므로 멈추고 바로 선택 크기로 키운다
      setFocus([id])
      selectNode(id)
      // 상세 패널에 가려지면 화면 안으로 옮긴다. 더블클릭을 방해하지 않도록 잠깐 기다린다.
      clearTimeout(keepTimerRef.current)
      keepTimerRef.current = setTimeout(() => {
        if (!cy.destroyed() && !busyRef.current) keepInView(cy, cy.getElementById(id))
      }, 300)
    })

    cy.on('dbltap', 'node', e => {
      const id = e.target.id()
      if (!isEntity(ontologyRef.current, id) || busyRef.current) return
      clearTimeout(keepTimerRef.current)
      toggleExpand(id)
    })

    // 우클릭(터치는 길게 누르기): 확장 범위 메뉴
    cy.on('cxttap', 'node', e => openScopeMenu(e.target))
    cy.on('taphold', 'node', e => {
      if (e.originalEvent?.type.startsWith('touch')) openScopeMenu(e.target)
    })

    // 빈 곳 클릭: 그래프의 선택/강조 해제
    cy.on('tap', e => {
      if (e.target !== cy) return
      pendingExpandRef.current = null
      onClearSelectionRef.current?.()
      if (!selectedUriRef.current && !highlightRef.current) return
      highlightRef.current = null
      selectedUriRef.current = null
      setFocus([])
      updateActionNode()
      applyDim()
    })

    // 호버/눌림 피드백: 살짝 커졌다가 눌리고 튕겨 돌아온다.
    cy.on('mouseover', 'node', e => {
      hoveredRef.current = e.target.id()
      pointAt(e.target.id())
      container.style.cursor = 'pointer'
      scaleNode(e.target, 1.08, 170, OVERSHOOT)
    })
    cy.on('mouseout', 'node', e => {
      if (hoveredRef.current === e.target.id()) hoveredRef.current = null
      unpoint()
      container.style.cursor = ''
      scaleNode(e.target, 1, 220, SOFT_OUT)
    })
    cy.on('tapstart', 'node', e => scaleNode(e.target, 0.88, 90, SOFT_OUT))
    cy.on('tapend', 'node', e => scaleNode(e.target, hoveredRef.current === e.target.id() ? 1.08 : 1, 320, OVERSHOOT))

    // 선택 노드 옆의 확장/접기 버튼이 팬·줌·배치 변화를 따라가도록 위치 갱신
    cy.on('render', updateActionNode)

    // 관계선을 끌어 곡률을 직접 고친다. 끌어서 지나간 자리를 곡선이 지나가고, 더블클릭하면 원래 모양으로 돌아간다.
    const isRelation = ed => !ed.hasClass('subclass') && !ed.hasClass('type') && !ed.hasClass('more-edge')
    let bend = null
    cy.on('tapstart', 'edge', e => {
      if (!isRelation(e.target)) return
      bend = { edge: e.target, x: e.renderedPosition.x, y: e.renderedPosition.y, moved: false }
      cy.userPanningEnabled(false)  // 선을 끄는 동안 화면이 같이 움직이지 않게
    })
    cy.on('tapdrag', e => {
      if (!bend) return
      if (!bend.moved) {
        if (Math.hypot(e.renderedPosition.x - bend.x, e.renderedPosition.y - bend.y) < 4) return
        bend.moved = true
        container.style.cursor = 'grabbing'
      }
      const a = bend.edge.source().position(), b = bend.edge.target().position(), p = e.position
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy)
      if (len < 1) return
      // 곡선이 포인터를 지나가도록 제어점을 잡는다. (2차 곡선의 꼭짓점은 제어점 거리의 절반)
      const dist = (dx * (p.y - a.y) - dy * (p.x - a.x)) / len
      const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len)
      bend.edge.scratch('bent', true)
      bend.edge.style({
        'curve-style': 'unbundled-bezier',
        'control-point-distances': [dist * 2],
        'control-point-weights': [Math.min(0.9, Math.max(0.1, along))],
      })
    })
    cy.on('tapend', () => {
      if (!bend) return
      cy.userPanningEnabled(true)
      container.style.cursor = ''
      bendMovedRef.current = bend.moved
      bend = null
      setTimeout(() => { bendMovedRef.current = false }, 0)
    })
    cy.on('dbltap', 'edge', e => {
      if (!isRelation(e.target)) return
      e.target.scratch('bent', false)
      arcSameRowEdges(cy, LAYOUTS[layoutIdx.current] === 'breadthfirst' ? new Map() : null)
    })
    cy.on('mouseover', 'edge', e => { if (isRelation(e.target) && !bend) container.style.cursor = 'grab' })
    cy.on('mouseout', 'edge', () => { if (!bend) container.style.cursor = '' })

    cy.on('tap', 'edge', e => {
      if (bendMovedRef.current) return // 선을 끈 뒤에는 선택하지 않는다
      if (e.target.hasClass('subclass') || e.target.hasClass('type')) return
      const propUri = e.target.data('propUri')
      const ont = ontologyRef.current
      if (ont?.objectProperties[propUri]) onSelectPropertyRef.current(propUri, 'objectProperty')
      else if (ont?.dataProperties[propUri]) onSelectPropertyRef.current(propUri, 'dataProperty')
    })

    const ro = new ResizeObserver(() => syncSize(cy))
    ro.observe(containerRef.current)

    return () => {
      ro.disconnect()
      container.removeEventListener('wheel', handleWheel)
      stage.removeEventListener('touchstart', pinchStart, true)
      stage.removeEventListener('touchmove', pinchMove, true)
      stage.removeEventListener('touchend', pinchEnd, true)
      stage.removeEventListener('touchcancel', pinchEnd, true)
      cy.destroy()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── colorMode / lang 변경 시 배치는 유지하고 표시만 갱신 ──
  useEffect(() => {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    if (!cy || !ont) return

    cy.nodes().not('.more').forEach(node => node.data(makeNodeData(node.id(), ont)))
    cy.edges('[propUri]').forEach(edge => {
      const uri  = edge.data('propUri')
      const prop = ont.objectProperties[uri] ?? ont.dataProperties[uri]
      edge.data('label', prop ? getDisplayName(prop, langRef.current) : localName(uri))
    })
  }, [colorMap, lang]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── 선택 항목 변경 ─────────────────────────────────────────
  useEffect(() => {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    if (!cy || !ont || !selectedItem) return
    // 온톨로지 개요는 그래프와 관계없다. 패널이 열린 크기만 맞춘다.
    if (selectedItem.type === 'ontology') { cy.resize(); return }

    highlightRef.current = null

    // 상세 패널이 열리며 줄어든 크기를 기준으로 배치한다.
    if (!selectedItem.fromGraph) cy.resize()

    // 그래프 안에서 고른 항목은 그래프를 유지한 채 강조/버튼 위치만 바꾼다.
    const isNode = selectedItem.type === 'class' || selectedItem.type === 'instance'
    if (selectedItem.fromGraph) {
      if (isNode) {
        const node = cy.getElementById(selectedItem.uri)
        if (node.nonempty()) {
          setFocus([selectedItem.uri])
          selectedUriRef.current = selectedItem.uri
          updateActionNode()
          applyDim()
          return
        }
      } else {
        selectedUriRef.current = null
        updateActionNode()
        applyDim()
        return
      }
    }

    if (isNode) {
      // 이미 띄운 그래프가 있으면 지우지 않고 옆에 더한다.
      if (cy.nodes().not('.leaving').nonempty()) return showBeside(selectedItem.uri)
      selectedUriRef.current = selectedItem.uri
      buildNodeGraph(cy, ont, selectedItem.uri)
    } else {
      if (cy.nodes().not('.leaving').nonempty()) return showPropBeside(selectedItem.uri, selectedItem.type)
      selectedUriRef.current = null
      buildPropGraph(cy, ont, selectedItem.uri, selectedItem.type)
    }
  }, [selectedItem])

  // 목록 등에서 고른 항목을 지금 그래프에 더해 보여준다. 이미 있으면 그 자리로 간다.
  function showBeside(uri) {
    return whenIdle((cy, ont) => {
      if (!isEntity(ont, uri)) return
      setScopeMenu(null)

      let node = cy.getElementById(uri)
      if (node.empty()) {
        const near = [...scopedNeighbors(ont, uri).nodeIds].find(id => cy.getElementById(id).nonempty())
        node = cy.add({ ...nodeSpec(uri, ont), position: spotFor(cy, near) })
        ownersRef.current.set(uri, new Set([BASE_OWNER]))
        node.style('opacity', 0)
        node.animate({ style: { opacity: 1 } }, { duration: 300 * MOTION, queue: false, complete: () => node.removeStyle('opacity') })
        refreshHidden()
        if (scopedNeighbors(ont, uri).edges.length < collectNeighbors(ont, uri).edges.length) {
          showToastRef.current('좁혀 둔 확장 범위로 보여줍니다 (우클릭으로 변경)')
        }
      }
      selectedUriRef.current = uri
      setFocus([uri])

      if (node.data('hidden') > 0 || node.data('hiddenEdges') > 0) expandNode(uri, undefined, true)
      else focusCamera(cy, node.closedNeighborhood().boundingBox())
      updateActionNode()
      applyDim()
    })
  }

  // 진행 중인 애니메이션이 끝난 뒤에 실행한다. 돌려주는 함수로 취소할 수 있다.
  function whenIdle(fn) {
    let timer
    const run = () => {
      const cy = cyRef.current, ont = ontologyRef.current
      if (!cy || cy.destroyed() || !ont) return
      if (busyRef.current) { timer = setTimeout(run, 100); return }
      fn(cy, ont)
    }
    run()
    return () => clearTimeout(timer)
  }

  // 속성은 Domain 과 Range 를 지금 그래프에 더하고, 그 연결만 도드라지게 한다.
  function showPropBeside(uri, type) {
    return whenIdle((cy, ont) => {
      const spec = propElements(ont, uri, type)
      setScopeMenu(null)
      selectedUriRef.current = null
      updateActionNode()
      if (!spec) { setFocus([]); applyDim(); return }

      const ids     = spec.nodes.map(n => n.data.id)
      const missing = spec.nodes.filter(n => cy.getElementById(n.data.id).empty())
      const startPos = new Map(cy.nodes().map(n => [n.id(), { ...n.position() }]))
      const pos      = new Map(startPos)
      let anchor = ids.find(id => startPos.has(id))
      const origin = anchor ? startPos.get(anchor) : spotFor(cy)
      const rest = missing.map(n => n.data.id)
      if (!anchor) {
        anchor = rest.shift()
        pos.set(anchor, origin)
      }
      const targets = arrangeFan(pos, anchor, rest)

      const added = cy.add([
        ...missing.map(n => ({ ...n, position: { ...origin } })),
        ...spec.edges.filter(e => cy.getElementById(e.data.id).empty()),
      ])
      added.forEach(el => ownersRef.current.set(el.id(), new Set([BASE_OWNER])))
      refreshHidden()
      highlightRef.current = [...ids, ...spec.edges.map(e => e.data.id)]
      setFocus(spec.nodes.filter(n => n.classes?.includes('focus')).map(n => n.data.id))
      if (added.nonempty()) playSpawn(cy, added.nodes(), added.edges(), startPos, targets)

      const points = ids.map(id => targets.get(id))
      const xs = points.map(q => q.x), ys = points.map(q => q.y)
      const x1 = Math.min(...xs) - 50, y1 = Math.min(...ys) - 40
      focusCamera(cy, { x1, y1, w: Math.max(...xs) + 50 - x1, h: Math.max(...ys) + 60 - y1 })
      applyDim()
    })
  }

  // 새 항목을 놓을 자리. 이어지는 노드(near)가 있으면 그 곁에, 없으면 그래프 바깥에 조금 띄워 놓는다.
  function spotFor(cy, near) {
    if (near) {
      const startPos = new Map(cy.nodes().map(n => [n.id(), { ...n.position() }]))
      return arrangeFan(startPos, near, ['__new__']).get('__new__')
    }
    // 그래프가 화면 비율에서 벗어나지 않도록 좁은 쪽(오른쪽 또는 아래)에 붙인다.
    const bb = cy.nodes().boundingBox()
    return bb.w / bb.h < cy.width() / cy.height()
      ? { x: bb.x2 + BESIDE_GAP, y: (bb.y1 + bb.y2) / 2 }
      : { x: (bb.x1 + bb.x2) / 2, y: bb.y2 + BESIDE_GAP }
  }

  // 전체 그래프 때문에 꺼 둔 인스턴스를 다시 켠다.
  function restoreInstances() {
    if (!restoreInstancesRef.current) return
    restoreInstancesRef.current = false
    showInstancesRef.current = true
    setShowInstances(true)
  }

  // 그래프에 띄운 것을 모두 걷어낸다.
  function clearGraph() {
    genRef.current++
    busyRef.current = false
    hoveredRef.current = null
    cyRef.current?.elements().stop()
    cyRef.current?.elements().remove()
    selectedUriRef.current = null
    ownersRef.current.clear()
    expansionsRef.current.clear()
    pendingExpandRef.current = null
    highlightRef.current = null
    setActionNode(null)
    setScopeMenu(null)
    setHasGraph(false)
    fullViewRef.current = false
    spreadRef.current = null
    restoreInstances()
  }

  // 파일이 바뀌거나 연결(상하위, Domain/Range)이 바뀌면 그래프를 다시 그리고, 이름·설명·인스턴스 내용만 바뀐 거라면
  // 그래프는 그대로 두고 맞춘다.
  const prevOntRef = useRef(null)
  useEffect(() => {
    const prev = prevOntRef.current
    prevOntRef.current = ontology
    if (prev && ontology && sameStructure(prev, ontology)) { syncInstances(); return }
    clearGraph()
    // 연결을 고친 경우에는 고른 항목으로 그래프를 다시 띄운다. (파일을 새로 열면 선택이 해제되어 해당 없음)
    const sel = selectedItem
    const cy = cyRef.current
    if (!prev || !ontology || !sel || !cy || ontology.origin !== prev.origin) return
    const isNode = sel.type === 'class' || sel.type === 'instance'
    if (isNode && isEntity(ontology, sel.uri)) { selectedUriRef.current = sel.uri; buildNodeGraph(cy, ontology, sel.uri) }
    else if (!isNode) buildPropGraph(cy, ontology, sel.uri, sel.type)
  }, [ontology]) // eslint-disable-line react-hooks/exhaustive-deps
  // 확장 범위는 파일을 새로 열 때만 버린다.
  useEffect(() => { scopeRef.current.clear() }, [ontology?.origin])

  // 인스턴스를 고친 뒤: 그래프에 있는 인스턴스의 이름과 인스턴스끼리의 선을 새 내용에 맞춘다. 배치와 화면은 그대로.
  function syncInstances() {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    if (!cy || !ont) return
    // 지워진 인스턴스는 선과 함께 서서히 사라지게 한다.
    const gone = cy.nodes('.instance').filter(n => !ont.instances[n.id()])
    if (gone.nonempty()) {
      const leaving = gone.union(gone.connectedEdges())
      leaving.forEach(el => { ownersRef.current.delete(el.id()); expansionsRef.current.forEach(ids => ids.delete(el.id())) })
      if (gone.some(n => n.id() === selectedUriRef.current)) selectedUriRef.current = null
      leaving.stop().addClass('leaving').animate({ style: { opacity: 0 } }, {
        duration: 220 * MOTION, queue: false,
        complete: () => { if (!cy.destroyed()) { leaving.remove(); refreshHidden(); applyDim(); updateActionNode(); setHasGraph(cy.elements().nonempty()) } },
      })
    }
    cy.batch(() => {
      cy.nodes('.instance').not('.leaving').forEach(n => {
        if (!ont.instances[n.id()]) return
        const { label } = makeNodeData(n.id(), ont)
        if (n.data('label') !== label) n.data('label', label)
      })
      // Class 소속이 바뀌면 type 선도 맞춘다.
      cy.edges().filter(e => e.id().startsWith('ty_') && !e.hasClass('leaving')).forEach(e => {
        const inst = ont.instances[e.data('source')]
        if (inst && !inst.types.includes(e.data('target'))) {
          ownersRef.current.delete(e.id())
          expansionsRef.current.forEach(ids => ids.delete(e.id()))
          e.remove()
        }
      })
      cy.nodes('.instance').not('.leaving').forEach(n => {
        ;(ont.instances[n.id()]?.types ?? []).forEach(t => {
          const edge = typeEdge(n.id(), t)
          if (cy.getElementById(t).nonempty() && cy.getElementById(edge.data.id).empty()) {
            cy.add(edge)
            ownersRef.current.set(edge.data.id, new Set([BASE_OWNER]))
          }
        })
      })
      // 없어진 관계의 선은 지우고
      cy.edges().filter(e => e.id().startsWith('as_') && !e.hasClass('leaving')).forEach(e => {
        const inst = ont.instances[e.data('source')]
        if (!inst || !inst.out.some(o => o.p === e.data('propUri') && o.id === e.data('target'))) {
          ownersRef.current.delete(e.id())
          expansionsRef.current.forEach(ids => ids.delete(e.id()))
          e.remove()
        }
      })
      // 새 관계는 양쪽이 모두 그래프에 있을 때 이어 준다.
      if (showInstancesRef.current) {
        cy.nodes('.instance').not('.leaving').forEach(n => {
          ;(ont.instances[n.id()]?.out ?? []).forEach(({ p, id }) => {
            const edge = assertionEdge(ont, p, n.id(), id)
            if (cy.getElementById(id).nonempty() && cy.getElementById(edge.data.id).empty()) {
              cy.add(edge)
              ownersRef.current.set(edge.data.id, new Set([BASE_OWNER]))
            }
          })
        })
      }
    })
    refreshHidden()
    applyDim()
    updateActionNode()
  }

  // ── 크기 변화 대응 ─────────────────────────────────────────
  // 그래프 영역의 크기가 바뀌어도 노드가 화면의 같은 자리에 머물게 한다.
  function syncSize(cy) {
    if (cy.destroyed()) return
    const left = containerRef.current.getBoundingClientRect().left
    const prev = containerLeftRef.current
    containerLeftRef.current = left
    cy.resize()
    const size = { w: cy.width(), h: cy.height() }
    const old  = containerSizeRef.current
    containerSizeRef.current = size
    // 높이까지 바뀌면 전체화면이나 창 크기 변화이므로, 보던 가운데를 유지한다.
    if (old && old.h !== size.h) cy.panBy({ x: (size.w - old.w) / 2, y: (size.h - old.h) / 2 })
    else if (prev !== null && prev !== left) cy.panBy({ x: prev - left, y: 0 })
  }

  // 상세 패널이 열려 그래프가 좁아진 다음에 실행
  function afterResize(cy, fn) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (cy.destroyed()) return
      syncSize(cy)
      fn()
    }))
  }

  // 클릭한 노드가 패널에 가려졌으면 화면 안으로 옮긴다
  function keepInView(cy, node) {
    if (node.empty()) return
    const { x, y } = node.renderedPosition()
    const pad = 60
    if (x < pad || y < pad || x > cy.width() - pad || y > cy.height() - pad) {
      cy.animate({ center: { eles: node } }, { duration: 350 * MOTION, easing: 'ease-in-out-cubic' })
    }
  }

  // ── 노드 데이터 생성 ──────────────────────────────────────
  const isEntity = (ont, u) => !!(ont?.classes[u] || ont?.instances[u])

  function selectNode(u) {
    if (ontologyRef.current?.instances[u]) onSelectInstance(u)
    else onSelectClass(u)
  }

  function makeNodeData(u, ont) {
    const inst = ont.instances[u]
    if (inst) {
      const name = getDisplayName(inst, langRef.current)
      const short = name.length > 32 ? `${name.slice(0, 31)}…` : name
      return { id: u, label: inst.hint ? `${short} · ${inst.hint}` : short }
    }
    const c     = ont.classes[u]
    const color = colorMapRef.current.get(u) ?? DEFAULT_STYLE
    return {
      id:          u,
      label:       c ? getDisplayName(c, langRef.current) : shorten(u, ont.prefixes),
      bgColor:     color.bg,
      borderColor: color.border,
    }
  }

  const nodeSpec = (u, ont, focus) => ({
    data: makeNodeData(u, ont),
    classes: [ont.instances[u] && 'instance', focus && 'focus'].filter(Boolean).join(' '),
  })

  const typeEdge = (inst, cls) =>
    ({ data: { id: `ty_${inst}_${cls}`, source: inst, target: cls, label: '' }, classes: 'type' })

  // 인스턴스끼리의 연결. Object Property 가 아니면 회색 선으로 구분한다.
  function assertionEdge(ont, p, source, target) {
    const prop = ont.objectProperties[p]
    return {
      data: { id: `as_${p}_${source}_${target}`, source, target, propUri: p, label: prop ? getDisplayName(prop, langRef.current) : localName(p) },
      classes: prop ? '' : 'link',
    }
  }

  // ids 에 든 인스턴스가 exists 인 다른 인스턴스와 맺은 관계선. Class 를 열 때 인스턴스끼리의 관계도 함께 그린다.
  function instanceLinks(ont, ids, exists) {
    const links = new Map()
    ids.forEach(id => {
      const inst = ont.instances[id]
      if (!inst) return
      inst.out.forEach(({ p, id: t }) => { if (exists(t)) { const e = assertionEdge(ont, p, id, t); links.set(e.data.id, e) } })
      inst.in.forEach(({ p, id: s }) => { if (exists(s)) { const e = assertionEdge(ont, p, s, id); links.set(e.data.id, e) } })
    })
    return [...links.values()]
  }

  function instanceNeighbors(ont, uri) {
    const inst  = ont.instances[uri]
    const edges = new Map()
    const add = e => edges.set(e.data.id, e)
    inst.types.forEach(t => { if (ont.classes[t]) add(typeEdge(uri, t)) })
    if (showInstancesRef.current) {
      inst.out.forEach(({ p, id }) => add(assertionEdge(ont, p, uri, id)))
      inst.in.forEach(({ p, id }) => add(assertionEdge(ont, p, id, uri)))
    }
    const nodeIds = new Set([...edges.values()].flatMap(e => [e.data.source, e.data.target]))
    nodeIds.delete(uri)
    return { nodeIds, edges: [...edges.values()] }
  }

  // ── 그래프 빌더 ───────────────────────────────────────────
  // 클래스 한 개의 1-hop 이웃(상위/하위/관계 클래스)과 연결 간선을 모은다.
  // 간선 id 는 어느 쪽 노드에서 모아도 같도록 방향 중립적으로 만든다.
  function collectNeighbors(ont, uri) {
    if (ont.instances[uri]) return instanceNeighbors(ont, uri)
    const cls = ont.classes[uri]
    const nodeIds = new Set()
    const edges   = new Map()
    if (!cls) return { nodeIds, edges: [] }

    const addEdge = (id, source, target, label, propUri) => {
      if (edges.has(id)) return
      nodeIds.add(source)
      nodeIds.add(target)
      edges.set(id, propUri
        ? { data: { id, source, target, label, propUri } }
        : { data: { id, source, target, label: '' }, classes: 'subclass' })
    }

    cls.superClasses.forEach(sup => addEdge(`sc_${uri}_${sup}`, uri, sup))
    cls.subClasses.forEach(sub => addEdge(`sc_${sub}_${uri}`, sub, uri))

    cls.outObjProps.forEach(pUri => {
      const p = ont.objectProperties[pUri]
      if (!p) return
      const label = getDisplayName(p, langRef.current)
      p.ranges.forEach(r => addEdge(`op_${pUri}_${uri}_${r}`, uri, r, label, pUri))
    })

    cls.inObjProps.forEach(pUri => {
      const p = ont.objectProperties[pUri]
      if (!p) return
      const label = getDisplayName(p, langRef.current)
      p.domains.forEach(d => addEdge(`op_${pUri}_${d}_${uri}`, d, uri, label, pUri))
    })

    if (showInstancesRef.current) {
      ;(ont.instancesOf[uri] ?? []).forEach(inst => {
        const e = typeEdge(inst, uri)
        nodeIds.add(inst)
        edges.set(e.data.id, e)
      })
    }

    nodeIds.delete(uri)
    return { nodeIds, edges: [...edges.values()] }
  }

  // 선택한 Class 또는 인스턴스와 1-hop 이웃. 인스턴스는 많을 수 있어 한 페이지만 그리고 나머지는 +N 으로 남긴다.
  function buildNodeGraph(cy, ont, uri) {
    if (!isEntity(ont, uri)) return

    const { nodeIds, edges } = scopedNeighbors(ont, uri)
    if (edges.length < collectNeighbors(ont, uri).edges.length) {
      showToastRef.current('좁혀 둔 확장 범위로 보여줍니다 (우클릭으로 변경)')
    }
    const ids       = [...nodeIds]
    const instances = ids.filter(id => ont.instances[id])
    const shown     = new Set([uri, ...ids.filter(id => !ont.instances[id]), ...instances.slice(0, PAGE_SIZE)])
    const rest      = instances.length - Math.min(instances.length, PAGE_SIZE)

    const drawn = new Map(edges.filter(e => shown.has(e.data.source) && shown.has(e.data.target)).map(e => [e.data.id, e]))
    if (showInstancesRef.current) {
      instanceLinks(ont, [...shown], id => shown.has(id)).forEach(e => drawn.set(e.data.id, e))
    }
    const elements = [
      ...[...shown].map(id => nodeSpec(id, ont, id === uri)),
      ...drawn.values(),
    ]
    if (rest > 0) {
      elements.push(
        { data: { id: `more::${uri}`, label: `+${rest}`, isMore: true, parentUri: uri }, classes: 'more' },
        { data: { id: `more_edge::${uri}`, source: uri, target: `more::${uri}`, label: '' }, classes: 'more-edge' },
      )
    }
    applyGraph(cy, elements, uri)
  }

  // 속성 하나를 그리는 데 필요한 노드와 간선. 간선 id 는 펼칠 때와 같게 해 겹쳐 그리지 않는다.
  function propElements(ont, uri, type) {
    const isObject = type === 'objectProperty'
    const prop = isObject ? ont.objectProperties[uri] : ont.dataProperties[uri]
    if (!prop || !prop.domains.length) return null

    const label = getDisplayName(prop, langRef.current)
    const nodes = new Map()
    const edges = []

    prop.domains.forEach(d => {
      if (!nodes.has(d))
        nodes.set(d, { data: makeNodeData(d, ont), classes: 'focus' })
    })
    prop.ranges.forEach(r => {
      if (!nodes.has(r))
        nodes.set(r, { data: makeNodeData(r, ont), classes: !isObject && !ont.classes[r] ? 'datatype' : '' })
    })
    prop.domains.forEach(d =>
      prop.ranges.forEach(r => {
        edges.push({
          data: { id: `${isObject ? 'op' : 'dp'}_${uri}_${d}_${r}`, source: d, target: r, label, propUri: uri },
          classes: isObject ? '' : 'data',
        })
      })
    )
    return { nodes: [...nodes.values()], edges }
  }

  function buildPropGraph(cy, ont, uri, type) {
    const spec = propElements(ont, uri, type)
    if (spec) applyGraph(cy, [...spec.nodes, ...spec.edges])
  }

  function buildFullGraph(cy, ont) {
    const nodes      = new Map()
    const edges      = []
    const addedEdges = new Set()

    Object.values(ont.classes).forEach(cls => {
      if (!nodes.has(cls.uri))
        nodes.set(cls.uri, { data: makeNodeData(cls.uri, ont) })

      cls.superClasses.forEach(sup => {
        if (!ont.classes[sup]) return
        if (!nodes.has(sup))
          nodes.set(sup, { data: makeNodeData(sup, ont) })
        const eid = `sc_${cls.uri}_${sup}`
        if (!addedEdges.has(eid)) {
          addedEdges.add(eid)
          edges.push({ data: { id: eid, source: cls.uri, target: sup, label: '' }, classes: 'subclass' })
        }
      })
    })

    Object.values(ont.objectProperties).forEach(p => {
      p.domains.forEach(d => p.ranges.forEach(r => {
        if (!ont.classes[d] || !ont.classes[r]) return
        const eid = `op_${p.uri}_${d}_${r}`
        if (!addedEdges.has(eid)) {
          addedEdges.add(eid)
          edges.push({ data: { id: eid, source: d, target: r, label: getDisplayName(p, langRef.current), propUri: p.uri } })
        }
      }))
    })

    applyGraph(cy, [...new Map([...nodes.values(), ...edges].map(el => [el.data.id, el])).values()])
  }

  function baseSize(node, focused = node.hasClass('focus')) {
    if (node.hasClass('more')) return MORE_SIZE
    if (node.hasClass('datatype')) return DATATYPE_SIZE
    if (node.hasClass('instance')) return focused ? 30 : INSTANCE_SIZE
    return focused ? FOCUS_SIZE : NODE_SIZE
  }

  // 선택 표시(.focus)를 옮긴다. 크기와 색이 한 번에 바뀌지 않도록 서서히 전환한다.
  function setFocus(ids) {
    const cy = cyRef.current
    if (!cy) return
    const next = new Set(ids)
    cy.nodes().not('.leaving').not('.spawning').forEach(node => {
      const on = next.has(node.id())
      if (on === node.hasClass('focus')) return
      node.addClass('fade')
      const from = node.width()
      node.toggleClass('focus', on)
      const k  = hoveredRef.current === node.id() ? 1.08 : 1
      const to = baseSize(node, on) * k
      node.scratch('_k', k)
      node.style({ width: from, height: from })
      node.animate(
        { style: { width: to, height: to } },
        {
          duration: 380 * MOTION, // 눌림 반동(320ms)보다 늦게 끝나야 최종 크기가 남는다
          easing: SOFT_OUT,
          queue: false,
          complete: () => { if (node.scratch('_k') === 1) node.removeStyle('width height') },
        }
      )
    })
  }

  // 새 그래프로 바꾼다. 양쪽에 다 있는 노드는 미끄러지듯 옮기고,
  // 빠지는 것은 흐려지며 사라지고, 새 것은 선택한 노드에서 퍼져 나온다.
  function applyGraph(cy, elements, anchorId) {
    const gen = ++genRef.current
    busyRef.current = true
    hoveredRef.current = null
    fullViewRef.current = false
    spreadRef.current = null
    cy.stop()
    cy.elements().stop()
    cy.elements('.leaving').remove()
    cy.elements().removeClass('spawning fade').removeStyle('opacity width height')
    setScopeMenu(null)
    highlightRef.current = null
    expansionsRef.current.clear()
    ownersRef.current.clear()
    pendingExpandRef.current = null

    const nextIds = new Set(elements.map(el => el.data.id))
    const gone  = cy.elements().filter(el => !nextIds.has(el.id()))
    const kept  = cy.elements().difference(gone)
    const added = cy.add(elements.filter(el => cy.getElementById(el.data.id).empty()))
    kept.removeClass('expanded')
    kept.forEach(el => el.data(elements.find(spec => spec.data.id === el.id()).data))

    const next  = kept.union(added)
    const nodes = next.nodes()
    next.forEach(el => ownersRef.current.set(el.id(), new Set([BASE_OWNER])))
    gone.addClass('leaving')
    setHasGraph(true)
    refreshHidden()

    // 목표 위치를 먼저 계산해 둔다. (화면은 움직이지 않는다)
    const from = new Map(kept.nodes().map(n => [n.id(), { ...n.position() }]))
    runLayoutSync(cy, null, next)
    const pos = new Map(nodes.map(n => [n.id(), { ...n.position() }]))
    separate(pos, new Set(pos.keys()), null)

    // 고른 노드가 이미 화면에 있었다면 그 자리를 기준으로, 아니면 화면 가운데에 펼친다.
    const anchorFrom = from.get(anchorId)
    const view = cy.extent()
    const xs0 = [...pos.values()].map(p => p.x), ys0 = [...pos.values()].map(p => p.y)
    const origin = anchorFrom
      ? pos.get(anchorId)
      : { x: (Math.min(...xs0) + Math.max(...xs0)) / 2, y: (Math.min(...ys0) + Math.max(...ys0)) / 2 }
    const base = anchorFrom ?? { x: view.x1 + view.w / 2, y: view.y1 + view.h / 2 }
    const dx = base.x - origin.x, dy = base.y - origin.y
    pos.forEach((p, id) => pos.set(id, { x: p.x + dx, y: p.y + dy }))
    const spawnAt = pos.get(anchorId) ?? base

    const addedNodes = added.nodes()
    const addedEdges = added.edges()
    addedNodes.addClass('spawning').style('opacity', 0)
    addedNodes.forEach(n => n.position(spawnAt))
    kept.nodes().forEach(n => n.position(from.get(n.id())))
    addedEdges.addClass('spawning').style('opacity', 0)

    const move = 480 * MOTION
    gone.animate({ style: { opacity: 0 } }, { duration: 200 * MOTION, queue: false })
    setFocus(elements.filter(el => el.classes?.split(' ').includes('focus')).map(el => el.data.id))
    kept.nodes().forEach(n => n.animate({ position: pos.get(n.id()) }, { duration: move, easing: 'ease-in-out-cubic', queue: false }))
    addedNodes.forEach(n => {
      n.animate({ position: pos.get(n.id()) }, { duration: move, easing: SOFT_OUT, queue: false })
      n.animate({ style: { opacity: 1 } }, { duration: move * 0.7, queue: false })
    })
    addedEdges.delay(move * 0.35).animate({ style: { opacity: 1 } }, { duration: move * 0.65 })

    if (nodes.nonempty()) {
      const xs = [...pos.values()].map(p => p.x), ys = [...pos.values()].map(p => p.y)
      const x1 = Math.min(...xs) - 50, y1 = Math.min(...ys) - 40
      focusCamera(cy, { x1, y1, w: Math.max(...xs) + 50 - x1, h: Math.max(...ys) + 60 - y1 }, true)
    }

    updateActionNode()
    applyDim()
    setTimeout(() => {
      if (genRef.current !== gen) return
      gone.remove()
      added.removeStyle('opacity')
      added.removeClass('spawning')
      busyRef.current = false
      refreshHidden()
      applyDim()
      updateActionNode()
    }, move + 60)
  }

  // ── 확장 / 접기 ───────────────────────────────────────────
  // 각 노드에 아직 그래프에 없는 이웃이 몇 개인지 기록한다. (라벨의 +N, 확장 버튼 활성화에 사용)
  function refreshHidden() {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    if (!cy || !ont) return
    cy.batch(() => {
      cy.nodes().forEach(node => {
        const { nodeIds, edges } = scopedNeighbors(ont, node.id())
        let hidden = 0
        nodeIds.forEach(id => { if (cy.getElementById(id).empty()) hidden++ })
        const hiddenEdges = edges.filter(e => cy.getElementById(e.data.id).empty()).length
        node.data({ hidden, hiddenEdges })
      })
    })
  }

  // 이 간선이 uri 에서 볼 때 어떤 항목인지: super, sub, out:속성, in:속성
  function scopeKeys(uri, { id, source, target, propUri }) {
    if (id.startsWith('ty_')) return [source === uri ? 'type' : 'inst']
    const keys = []
    if (source === uri) keys.push(propUri ? `out:${propUri}` : 'super')
    if (target === uri) keys.push(propUri ? `in:${propUri}` : 'sub')
    return keys
  }

  // 우클릭으로 끈 항목은 이웃에서 뺀다.
  function scopedNeighbors(ont, uri) {
    const all = collectNeighbors(ont, uri)
    const off = scopeRef.current.get(uri)
    if (!off?.size) return all
    const edges = all.edges.filter(e => scopeKeys(uri, e.data).some(k => !off.has(k)))
    const nodeIds = new Set(edges.flatMap(e => [e.data.source, e.data.target]))
    nodeIds.delete(uri)
    return { nodeIds, edges }
  }

  // only: 이번에 새로 켠 항목. 주어지면 그 항목만 펼치고 나머지는 더보기에 남긴다.
  // keepPlace: 정렬 방식과 상관없이 기존 배치를 건드리지 않고 둘레에만 놓는다.
  function expandNode(uri, only, keepPlace) {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    const node = cy?.getElementById(uri)
    if (!cy || !ont || !node || node.empty() || busyRef.current) return

    // 아직 그래프에 없는 이웃 중 한 페이지만 펼치고, 나머지는 "+N" 더보기 노드로 남긴다.
    const { nodeIds, edges } = scopedNeighbors(ont, uri)
    const missing = [...nodeIds].filter(id => cy.getElementById(id).empty())
    const wanted  = !only ? missing : missing.filter(id => edges.some(e =>
      (e.data.source === id || e.data.target === id) && scopeKeys(uri, e.data).some(k => only.has(k))))
    const pageIds   = wanted.slice(0, PAGE_SIZE)
    const pageSet   = new Set(pageIds)
    const restCount = missing.length - pageIds.length
    const exists    = id => cy.getElementById(id).nonempty() || pageSet.has(id)
    const newEdges  = edges.filter(e =>
      cy.getElementById(e.data.id).empty() && exists(e.data.source) && exists(e.data.target))
    // 새로 나온 인스턴스가 이미 그려진 인스턴스와 맺은 관계도 이어 준다.
    if (showInstancesRef.current) {
      const have = new Set(newEdges.map(e => e.data.id))
      instanceLinks(ont, pageIds, exists).forEach(e => {
        if (!have.has(e.data.id) && cy.getElementById(e.data.id).empty()) newEdges.push(e)
      })
    }

    if (!pageIds.length && !newEdges.length && !(only && restCount > 0)) {
      if (!only) showToastRef.current('더 펼칠 항목이 없습니다')
      return
    }

    // 이전 "더보기" 노드는 걷어내고 남은 수에 맞춰 다시 만든다.
    const moreId     = `more::${uri}`
    const moreEdgeId = `more_edge::${uri}`
    const prevMore   = cy.getElementById(moreId)
    if (prevMore.nonempty()) {
      prevMore.remove()
      ;[moreId, moreEdgeId].forEach(id => {
        expansionsRef.current.get(uri)?.delete(id)
        ownersRef.current.delete(id)
      })
    }

    const startPos = new Map(cy.nodes().map(n => [n.id(), { ...n.position() }]))
    const center   = startPos.get(uri)
    const newNodeIds = restCount > 0 ? [...pageIds, moreId] : pageIds

    cy.add([
      ...pageIds.map(id => ({ ...nodeSpec(id, ont), position: { ...center } })),
      ...(restCount > 0
        ? [
            { data: { id: moreId, label: `+${restCount}`, isMore: true, parentUri: uri }, classes: 'more', position: { ...center } },
            { data: { id: moreEdgeId, source: uri, target: moreId, label: '' }, classes: 'more-edge' },
          ]
        : []),
      ...newEdges,
    ])

    // 이 확장이 필요로 하는 요소(이미 있던 것 포함)의 소유자로 등록
    const ids = new Set()
    nodeIds.forEach(id => { if (cy.getElementById(id).nonempty()) ids.add(id) })
    ;[...edges, ...newEdges].forEach(e => { if (cy.getElementById(e.data.id).nonempty()) ids.add(e.data.id) })
    if (restCount > 0) { ids.add(moreId); ids.add(moreEdgeId) }
    const prevIds = expansionsRef.current.get(uri) ?? new Set()
    ids.forEach(id => {
      prevIds.add(id)
      if (!ownersRef.current.has(id)) ownersRef.current.set(id, new Set())
      ownersRef.current.get(id).add(uri)
    })
    expansionsRef.current.set(uri, prevIds)
    node.addClass('expanded')
    refreshHidden()

    // 1) 애니메이션 없이 최종 위치를 계산: fcose 일 때는 바깥쪽 부채꼴 + 겹침 해소, 그 외는 해당 레이아웃으로 전체 재배치
    if (keepPlace || LAYOUTS[layoutIdx.current] === 'fcose') {
      const pos = arrangeFan(startPos, uri, newNodeIds)
      separate(pos, new Set(newNodeIds), uri)
      pos.forEach((p, id) => cy.getElementById(id).position(p))
    } else {
      runLayoutSync(cy, startPos)
    }
    const targets = new Map(cy.nodes().map(n => [n.id(), { ...n.position() }]))
    const bb = cy.getElementById(uri).closedNeighborhood().boundingBox()

    // 2) 시작 상태(기존 노드는 원래 자리, 새 노드는 부모 위치)로 되돌린 뒤 3) 애니메이션으로 펼친다.
    const newSet   = new Set(newNodeIds)
    const newNodes = cy.nodes().filter(n => newSet.has(n.id()))
    const newEdgeIds = new Set(newEdges.map(e => e.data.id))
    if (restCount > 0) newEdgeIds.add(moreEdgeId)
    const newEdgeEles = cy.edges().filter(e => newEdgeIds.has(e.id()))
    cy.nodes().forEach(n => n.position(startPos.get(n.id()) ?? { ...center }))
    playSpawn(cy, newNodes, newEdgeEles, startPos, targets)
    focusCamera(cy, bb)
    updateActionNode()
  }

  // 확장한 노드 둘레에 새 노드 자리를 정한다. 그래프 중심에서 멀어지는 쪽(바깥쪽)부터 부채꼴로 채우고,
  // 이미 노드가 있는 자리는 건너뛰며, 모자라면 바깥 고리로 넘어간다. 기존 노드를 포함한 전체 위치 맵을 돌려준다.
  function arrangeFan(startPos, uri, newIds) {
    const pos = new Map([...startPos].map(([id, p]) => [id, { ...p }]))
    const P = startPos.get(uri)
    let sx = 0, sy = 0
    startPos.forEach(p => { sx += p.x; sy += p.y })
    const dx = P.x - sx / startPos.size
    const dy = P.y - sy / startPos.size
    const base = Math.hypot(dx, dy) < 40 ? -Math.PI / 2 : Math.atan2(dy, dx) // 중심 노드는 위쪽부터 양옆으로

    const taken = [...pos.values()]
    const collides = (x, y) => taken.some(o => Math.abs(o.x - x) < BOX_W && Math.abs(o.y - y) < BOX_H)

    newIds.forEach(id => {
      let spot = null
      for (let ring = 0; ring < 10 && !spot; ring++) {
        const r     = 135 + ring * 95
        const step  = Math.max(0.3, 108 / r)
        const slots = Math.floor((2 * Math.PI) / step)
        for (let j = 0; j < slots && !spot; j++) {
          const off = (j % 2 ? 1 : -1) * Math.ceil(j / 2) * step // 0, +s, -s, +2s, -2s ...
          const x = P.x + r * Math.cos(base + off)
          const y = P.y + r * Math.sin(base + off)
          if (!collides(x, y)) spot = { x, y }
        }
      }
      if (!spot) spot = { x: P.x + 135, y: P.y }
      pos.set(id, spot)
      taken.push(spot)
    })
    return pos
  }

  // 겹침 해소: 새 노드가 낀 겹친 쌍을 반복해서 밀어낸다. 새 노드가 많이 움직이고 기존 노드는 조금만, 부모는 거의 고정.
  function separate(pos, newSet, uri) {
    const ids = [...pos.keys()]
    const weight = id => (id === uri ? 0.05 : newSet.has(id) ? 1 : 0.3)
    for (let iter = 0; iter < 40; iter++) {
      let moved = false
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = ids[i], b = ids[j]
          if (!newSet.has(a) && !newSet.has(b)) continue
          const pa = pos.get(a), pb = pos.get(b)
          const ox = BOX_W - Math.abs(pa.x - pb.x)
          const oy = BOX_H - Math.abs(pa.y - pb.y)
          if (ox <= 0 || oy <= 0) continue
          moved = true
          const wa = weight(a), wb = weight(b)
          const shareA = wb / (wa + wb), shareB = wa / (wa + wb)
          if (ox < oy) {
            const sign = pa.x >= pb.x ? 1 : -1
            pa.x += sign * ox * shareA
            pb.x -= sign * ox * shareB
          } else {
            const sign = pa.y >= pb.y ? 1 : -1
            pa.y += sign * oy * shareA
            pb.y -= sign * oy * shareB
          }
        }
      }
      if (!moved) break
    }
  }

  // 새 노드는 부모에서 0 크기로 시작해 스프링처럼 튀어나오고(순차), 간선은 뒤따라 나타난다.
  function playSpawn(cy, newNodes, newEdges, startPos, targets) {
    const gen     = genRef.current
    const count   = newNodes.length
    const stagger = Math.min(50, 360 / Math.max(count, 1)) * MOTION
    const dur     = 520 * MOTION

    busyRef.current = true
    newNodes.addClass('spawning')
    newNodes.style({ opacity: 0, width: 4, height: 4 })
    newEdges.style('opacity', 0)

    newNodes.forEach((nd, i) => {
      setTimeout(() => {
        if (genRef.current !== gen || nd.removed()) return
        nd.animate({ position: targets.get(nd.id()) }, { duration: dur, easing: OVERSHOOT })
        nd.animate(
          { style: { opacity: 1, width: baseSize(nd), height: baseSize(nd) } },
          {
            duration: dur * 0.6,
            easing: SOFT_OUT,
            queue: false,
            complete: () => { nd.removeStyle('opacity width height'); nd.removeClass('spawning') },
          }
        )
      }, i * stagger)
    })

    // 배치 변화로 위치가 바뀌는 기존 노드(fcose 외 레이아웃)는 부드럽게 이동
    cy.nodes().not(newNodes).forEach(n => {
      const from = startPos.get(n.id()), to = targets.get(n.id())
      if (from && to && (Math.abs(from.x - to.x) > 0.5 || Math.abs(from.y - to.y) > 0.5)) {
        n.animate({ position: to }, { duration: 450 * MOTION, easing: SOFT_OUT })
      }
    })

    setTimeout(() => {
      if (genRef.current !== gen) return
      newEdges.animate({ style: { opacity: 1 } }, {
        duration: 300 * MOTION,
        easing: 'ease-out',
        complete: () => newEdges.removeStyle('opacity'),
      })
    }, count * stagger * 0.5 + 120 * MOTION)

    setTimeout(() => {
      if (genRef.current !== gen) return
      busyRef.current = false
      applyDim()
      updateActionNode()
    }, count * stagger + dur + 120)
  }

  // 확장한 노드와 그 이웃이 한눈에 보이도록 카메라를 부드럽게 옮긴다. (확대는 하지 않는다)
  function focusCamera(cy, bb, allowZoomIn = false) {
    const w = cy.width(), h = cy.height()
    const small = w < 600 // 폰: 여백을 줄이고, 너무 작아 읽을 수 없게 줄이지는 않는다
    const pad  = small ? 24 : 80
    const fit  = Math.min((w - 2 * pad) / bb.w, (h - 2 * pad) / bb.h)
    let z = Math.max(cy.minZoom(), Math.min(allowZoomIn ? Math.min(fit, 1.5) : cy.zoom(), fit))
    let cx = bb.x1 + bb.w / 2, cyy = bb.y1 + bb.h / 2
    if (small && z < MOBILE_MIN_ZOOM) {
      // 다 담으면 너무 작아지므로 읽을 수 있는 크기로 두고, 고른 노드가 가운데 오게 한다
      z = Math.min(MOBILE_MIN_ZOOM, allowZoomIn ? MOBILE_MIN_ZOOM : Math.max(z, cy.zoom()))
      const sel = selectedUriRef.current ? cy.getElementById(selectedUriRef.current) : null
      if (sel && sel.nonempty()) { cx = sel.position().x; cyy = sel.position().y }
    }
    cy.animate(
      { zoom: z, pan: { x: w / 2 - cx * z, y: h / 2 - cyy * z } },
      { duration: 560 * MOTION, easing: 'ease-in-out-cubic' }
    )
  }

  // 접기: 이 확장이 필요로 하던 요소 중 더 이상 아무도 필요로 하지 않는 것의 id 를 모은다.
  function releaseExpansion(uri, out) {
    const ids = expansionsRef.current.get(uri)
    if (!ids) return
    expansionsRef.current.delete(uri)
    cyRef.current?.getElementById(uri).removeClass('expanded')

    const orphaned = []
    ids.forEach(id => {
      const owners = ownersRef.current.get(id)
      if (!owners) return
      owners.delete(uri)
      if (owners.size === 0) {
        ownersRef.current.delete(id)
        orphaned.push(id)
      }
    })
    out.push(...orphaned)
    // 제거되는 노드가 스스로 확장돼 있었다면 그 확장도 함께 접는다.
    orphaned.forEach(id => releaseExpansion(id, out))
  }

  // ── 확장 범위 (우클릭 메뉴) ─────────────────────────────────
  // 지금 켜져 있는 항목. 범위를 정한 적이 없으면 화면에 보이는 연결을 기준으로 한다.
  function includedKeys(uri) {
    const off = scopeRef.current.get(uri)
    const cy = cyRef.current
    const keys = new Set()
    if (off) {
      collectNeighbors(ontologyRef.current, uri).edges.forEach(e => {
        scopeKeys(uri, e.data).forEach(k => { if (!off.has(k)) keys.add(k) })
      })
      return keys
    }
    collectNeighbors(ontologyRef.current, uri).edges.forEach(e => {
      const el = cy.getElementById(e.data.id)
      if (el.nonempty() && !el.hasClass('leaving')) scopeKeys(uri, e.data).forEach(k => keys.add(k))
    })
    return keys
  }

  function openScopeMenu(node) {
    const ont = ontologyRef.current
    const uri = node.id()
    if (!isEntity(ont, uri) || busyRef.current) return

    const neighbors = new Map() // 항목 → 이웃 클래스
    collectNeighbors(ont, uri).edges.forEach(({ data }) => {
      scopeKeys(uri, data).forEach(key => {
        if (!neighbors.has(key)) neighbors.set(key, new Set())
        neighbors.get(key).add(data.source === uri ? data.target : data.source)
      })
    })
    const row = (id, label, test) => {
      const keys = [...neighbors.keys()].filter(test)
      return { id, label, keys, count: new Set(keys.flatMap(k => [...neighbors.get(k)])).size }
    }
    const properties = [...neighbors.keys()]
      .filter(k => k.includes(':'))
      .map(k => {
        const out  = k.startsWith('out:')
        const prop = ont.objectProperties[k.slice(k.indexOf(':') + 1)]
        const name = prop ? getDisplayName(prop, langRef.current) : localName(k.slice(k.indexOf(':') + 1))
        return row(k, `${name} ${out ? '→' : '←'}`, x => x === k)
      })
      .sort((a, b) => a.label.localeCompare(b.label))

    setPointedId(null)
    const { x, y } = node.renderedPosition()
    setScopeMenu({
      uri,
      title: node.data('label'),
      x: x + 28,
      y: y - 16,
      included: includedKeys(uri),
      rows: [
        row('all', '전체', () => true),
        ...(ont.instances[uri]
          ? [row('type', 'Class', k => k === 'type')]
          : [
              row('super', 'SuperClass', k => k === 'super'),
              row('sub', 'SubClass', k => k === 'sub'),
              ...(ont.instancesOf[uri] ? [row('inst', 'Instance', k => k === 'inst')] : []),
            ]),
        row('out', 'Outbound', k => k.startsWith('out:')),
        row('in', 'Inbound', k => k.startsWith('in:')),
      ],
      properties,
    })
  }

  function toggleScope(keys) {
    if (!scopeMenu || busyRef.current) return
    const { uri } = scopeMenu
    const included = includedKeys(uri)
    const turnOn = !keys.every(k => included.has(k))
    const added = new Set(turnOn ? keys.filter(k => !included.has(k)) : [])
    keys.forEach(k => (turnOn ? included.add(k) : included.delete(k)))
    const off = new Set(scopeRef.current.get(uri))
    scopeMenu.rows[0].keys.forEach(k => (included.has(k) ? off.delete(k) : off.add(k)))
    scopeRef.current.set(uri, off)
    setScopeMenu(menu => ({ ...menu, included: new Set(included) }))
    applyScope(uri, added)
  }

  // 꺼진 항목의 연결을 걷어내고(그 너머에 딸린 노드 포함), 새로 켠 항목을 펼친다.
  function applyScope(uri, added) {
    const cy   = cyRef.current
    const ont  = ontologyRef.current
    const node = cy.getElementById(uri)
    const off = scopeRef.current.get(uri)

    const drop = collectNeighbors(ont, uri).edges
      .filter(e => scopeKeys(uri, e.data).every(k => off.has(k)))
      .reduce((acc, e) => acc.union(cy.getElementById(e.data.id)), cy.collection())
    const more = cy.getElementById(`more::${uri}`).union(cy.getElementById(`more_edge::${uri}`))

    // 끊긴 뒤 이 노드와 이어지지 않게 되는 덩어리는 함께 사라진다.
    const parts = cy.elements().not(drop).not(more).components()
    let cut = cy.collection()
    drop.connectedNodes().forEach(end => {
      const part = parts.find(c => c.contains(end))
      if (part && !part.contains(node)) cut = cut.union(part)
    })
    const leaving = drop.union(more).union(cut).union(cut.nodes().connectedEdges())

    const finish = () => {
      refreshHidden()
      expandNode(uri, added)
      if (!busyRef.current) {
        applyDim()
        updateActionNode()
      }
    }
    if (leaving.empty()) { finish(); return }

    const gone = new Set(leaving.map(el => el.id()))
    gone.forEach(id => {
      ownersRef.current.delete(id)
      expansionsRef.current.delete(id)
    })
    expansionsRef.current.forEach((ids, owner) => {
      gone.forEach(id => ids.delete(id))
      if (!ids.size) {
        expansionsRef.current.delete(owner)
        cy.getElementById(owner).removeClass('expanded')
      }
    })
    // 선택해 둔 노드가 사라지면 메뉴를 연 노드를 대신 선택한다.
    if (gone.has(selectedUriRef.current)) {
      selectedUriRef.current = uri
      setFocus([uri])
      selectNode(uri)
    }

    const gen = genRef.current
    busyRef.current = true
    hoveredRef.current = null
    leaving.stop()
    leaving.removeClass('fade').addClass('leaving')
    leaving.animate({ style: { opacity: 0 } }, { duration: 220 * MOTION, queue: false })
    setTimeout(() => {
      if (genRef.current !== gen) return
      leaving.remove()
      busyRef.current = false
      finish()
    }, 220 * MOTION + 30)
  }

  // 전체 그래프의 Class 둘레에 인스턴스를 조금씩 붙인다. 남은 수는 +N 으로 둔다.
  // 붙일 자리가 나도록 Class 간격을 벌리고(상대 배치는 유지), 선은 Class 와의 연결만 그린다.
  function attachInstances() {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    const startPos = new Map(cy.nodes().map(n => [n.id(), { ...n.position() }]))

    const groups = cy.nodes().not('.leaving').map(node => {
      const uri = node.id()
      const ids = [...scopedNeighbors(ont, uri).nodeIds].filter(id => ont.instances[id])
      return { uri, ids, page: ids.filter(id => !startPos.has(id)).slice(0, FULL_PAGE_SIZE) }
    }).filter(g => g.page.length)
    if (!groups.length) { refreshHidden(); updateActionNode(); return }

    const placed = spreadFor(startPos, new Set(groups.map(g => g.uri)))
    spreadRef.current = new Map([...startPos].map(([id, p]) => {
      const q = placed.get(id)
      return [id, { x: q.x - p.x, y: q.y - p.y }]
    }))

    const shown = new Set(groups.flatMap(g => g.page)) // 여러 Class 에 속한 인스턴스는 한 번만 그린다
    const exists = id => startPos.has(id) || shown.has(id)
    const nodes = []
    const edges = new Map()
    const done = new Set()

    groups.forEach(({ uri, ids, page }) => {
      const fresh = page.filter(id => !done.has(id))
      fresh.forEach(id => done.add(id))
      const rest = ids.filter(id => !exists(id)).length
      const moreId = `more::${uri}`, moreEdgeId = `more_edge::${uri}`
      const addMore = rest > 0 && cy.getElementById(moreId).empty()
      const newIds = addMore ? [...fresh, moreId] : fresh

      const center = placed.get(uri)
      newIds.forEach((id, i) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * i) / newIds.length
        placed.set(id, { x: center.x + RING_X * Math.cos(angle), y: center.y + RING_Y * Math.sin(angle) })
      })
      nodes.push(...fresh.map(id => ({ ...nodeSpec(id, ont), position: { ...placed.get(id) } })))
      if (addMore) {
        nodes.push({ data: { id: moreId, label: `+${rest}`, isMore: true, parentUri: uri }, classes: 'more', position: { ...placed.get(moreId) } })
        edges.set(moreEdgeId, { data: { id: moreEdgeId, source: uri, target: moreId, label: '' }, classes: 'more-edge' })
      }

      // 접기(−)로 걷을 수 있게 Class 의 확장으로 등록한다.
      const owned = new Set(expansionsRef.current.get(uri))
      const mine = new Set(page)
      page.forEach(id => owned.add(id))
      scopedNeighbors(ont, uri).edges.forEach(e => {
        if (!e.data.id.startsWith('ty_') || !mine.has(e.data.source)) return
        edges.set(e.data.id, e)
        owned.add(e.data.id)
      })
      // 인스턴스끼리의 관계선
      instanceLinks(ont, page, exists).forEach(e => {
        if (cy.getElementById(e.data.id).nonempty()) return
        edges.set(e.data.id, e)
        owned.add(e.data.id)
      })
      if (addMore) { owned.add(moreId); owned.add(moreEdgeId) }
      owned.forEach(id => {
        if (!ownersRef.current.has(id)) ownersRef.current.set(id, new Set())
        ownersRef.current.get(id).add(uri)
      })
      expansionsRef.current.set(uri, owned)
      cy.getElementById(uri).addClass('expanded')
    })

    // 수백 개를 하나씩 튀어나오게 하면 화면이 멈춘다. Class 가 자리를 비키고 나면 한꺼번에 서서히 띄운다.
    const classes = cy.nodes()
    const added = cy.add([...nodes, ...edges.values()])
    added.addClass('spawning').style('opacity', 0)
    refreshHidden()

    const gen = genRef.current
    const move = 450 * MOTION, fade = 300 * MOTION
    busyRef.current = true
    classes.forEach(n => n.animate({ position: placed.get(n.id()) }, { duration: move, easing: 'ease-in-out-cubic' }))
    fitPoints(cy, [...placed.values()])
    setTimeout(() => {
      if (genRef.current !== gen) return
      added.animate({ style: { opacity: 1 } }, { duration: fade, queue: false })
    }, move)
    setTimeout(() => {
      if (genRef.current !== gen) return
      added.removeStyle('opacity')
      added.removeClass('spawning')
      busyRef.current = false
      applyDim()
      updateActionNode()
    }, move + fade + 60)
  }

  // 인스턴스 고리가 들어갈 만큼 겹치는 Class 를 서로 밀어낸 위치를 구한다.
  function spreadFor(startPos, ringed) {
    const pos = new Map([...startPos].map(([id, p]) => [id, { ...p }]))
    const list = [...pos].map(([id, p]) => ({ p, r: ringed.has(id) ? RING_X + 20 : 45 }))
    for (let iter = 0; iter < 300; iter++) {
      let moved = false
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j]
          const dx = b.p.x - a.p.x, dy = b.p.y - a.p.y
          const dist = Math.hypot(dx, dy) || 1
          const gap = a.r + b.r - dist
          if (gap <= 1) continue
          moved = true
          const ux = dx / dist, uy = dist === 1 && !dx ? 1 : dy / dist
          a.p.x -= ux * gap / 2; a.p.y -= uy * gap / 2
          b.p.x += ux * gap / 2; b.p.y += uy * gap / 2
        }
      }
      if (!moved) break
    }
    return pos
  }

  // 벌려 둔 Class 를 제자리로 모은다. 그 사이에 옮긴 만큼은 그대로 둔다.
  function gatherClasses() {
    const cy = cyRef.current
    const offsets = spreadRef.current
    spreadRef.current = null
    if (!cy || !offsets) return

    const gen = genRef.current
    const targets = cy.nodes().map(n => {
      const p = n.position(), d = offsets.get(n.id()) ?? { x: 0, y: 0 }
      return { n, to: { x: p.x - d.x, y: p.y - d.y } }
    })
    busyRef.current = true
    targets.forEach(({ n, to }) => n.animate({ position: to }, { duration: 450 * MOTION, easing: 'ease-in-out-cubic' }))
    fitPoints(cy, targets.map(t => t.to))
    setTimeout(() => {
      if (genRef.current !== gen) return
      busyRef.current = false
      updateActionNode()
    }, 450 * MOTION + 60)
  }

  // 주어진 위치들이 모두 보이도록 카메라를 옮긴다.
  function fitPoints(cy, points) {
    if (!points.length) return
    const xs = points.map(p => p.x), ys = points.map(p => p.y)
    const x1 = Math.min(...xs) - 50, y1 = Math.min(...ys) - 40
    focusCamera(cy, { x1, y1, w: Math.max(...xs) + 50 - x1, h: Math.max(...ys) + 60 - y1 }, true)
  }

  // 인스턴스와 그에 딸린 선만 지운다. 나머지 노드, 배치, 화면 위치는 그대로 둔다.
  function removeInstances() {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    const instances = cy.nodes('.instance')
    const gone = new Set(instances.map(n => n.id()))
    let leaving = instances.union(instances.connectedEdges())

    // "+N" 은 인스턴스를 뺀 수로 고치고, 남는 게 없으면 함께 지운다.
    cy.nodes('.more').forEach(more => {
      const parent = more.data('parentUri')
      const rest = gone.has(parent) ? 0 : [...scopedNeighbors(ont, parent).nodeIds]
        .filter(id => cy.getElementById(id).empty()).length
      if (rest) more.data('label', `+${rest}`)
      else leaving = leaving.union(more).union(more.connectedEdges())
    })
    leaving.forEach(el => { gone.add(el.id()) })

    // 사라지는 인스턴스가 펼쳤던 항목은 그 인스턴스를 펼친 쪽이 이어받는다. (없으면 계속 남는다)
    const heirs = (id, seen = new Set()) => [...(ownersRef.current.get(id) ?? [])].flatMap(owner => {
      if (!gone.has(owner)) return [owner]
      if (seen.has(owner)) return []
      seen.add(owner)
      return heirs(owner, seen)
    })
    const owners = new Map()
    ownersRef.current.forEach((_, id) => {
      if (gone.has(id)) return
      const next = new Set(heirs(id).filter(owner => owner !== id))
      owners.set(id, next.size ? next : new Set([BASE_OWNER]))
    })
    ownersRef.current = owners
    expansionsRef.current = new Map()
    owners.forEach((set, id) => set.forEach(owner => {
      if (owner === BASE_OWNER) return
      if (!expansionsRef.current.has(owner)) expansionsRef.current.set(owner, new Set())
      expansionsRef.current.get(owner).add(id)
    }))
    cy.nodes().forEach(n => { if (!expansionsRef.current.has(n.id())) n.removeClass('expanded') })

    // 선택해 둔 인스턴스는 그래프 강조만 푼다. 상세 패널은 그대로 둔다.
    if (gone.has(selectedUriRef.current)) selectedUriRef.current = null
    if (gone.has(hoveredRef.current)) hoveredRef.current = null
    setPointedId(null)

    const done = () => {
      refreshHidden()
      applyDim()
      updateActionNode()
      setHasGraph(cy.elements().nonempty())
      gatherClasses()
    }
    if (leaving.empty()) { done(); return }

    const gen = genRef.current
    busyRef.current = true
    leaving.stop()
    leaving.removeClass('fade').addClass('leaving')
    leaving.animate({ style: { opacity: 0 } }, { duration: 220 * MOTION, queue: false })
    applyDim()
    setTimeout(() => {
      if (genRef.current !== gen) return
      leaving.remove()
      busyRef.current = false
      done()
    }, 220 * MOTION + 30)
  }

  function collapseNode(uri) {
    const cy = cyRef.current
    if (!cy || busyRef.current || !expansionsRef.current.has(uri)) return

    const gen = genRef.current
    const out = []
    releaseExpansion(uri, out)

    const leaving = out
      .map(id => cy.getElementById(id))
      .reduce((acc, el) => acc.union(el), cy.collection())
    const leavingNodes = leaving.nodes()
    const parentPos = { ...cy.getElementById(uri).position() }
    const dur = 320 * MOTION

    busyRef.current = true
    if (hoveredRef.current && leaving.some(el => el.id() === hoveredRef.current)) hoveredRef.current = null
    leaving.addClass('leaving')
    leaving.stop()

    // 노드는 부모 쪽으로 빨려 들어가며 작아지고, 간선은 먼저 사라진다.
    leaving.edges().animate({ style: { opacity: 0 } }, { duration: dur * 0.6, easing: 'ease-in' })
    leavingNodes.forEach(nd => {
      nd.animate({ position: { ...parentPos } }, { duration: dur, easing: 'ease-in-cubic' })
      nd.animate({ style: { opacity: 0, width: 4, height: 4 } }, { duration: dur, easing: 'ease-in', queue: false })
    })

    setTimeout(() => {
      if (genRef.current !== gen) return
      leaving.remove()
      busyRef.current = false
      refreshHidden()
      applyDim()
      updateActionNode()
    }, dur + 40)
  }

  function toggleExpand(uri) {
    const node = cyRef.current?.getElementById(uri)
    if (!node || node.empty()) return
    if (node.data('hidden') > 0 || node.data('hiddenEdges') > 0) expandNode(uri)
    else if (expansionsRef.current.has(uri)) collapseNode(uri)
    else showToastRef.current('더 펼칠 항목이 없습니다')
  }

  const closeScopeMenu = useCallback(() => setScopeMenu(null), [])

  // 확장/접기 버튼은 선택한 노드에 마우스를 올렸을 때만 보인다.
  // 나타날 때는 바로, 사라질 때는 잠깐 기다렸다가 서서히. (노드에서 버튼으로 옮겨 갈 시간)
  function pointAt(id) {
    clearTimeout(pointTimerRef.current)
    setPointedId(id)
  }
  function unpoint() {
    clearTimeout(pointTimerRef.current)
    pointTimerRef.current = setTimeout(() => setPointedId(null), 500)
  }

  function updateActionNode() {
    const cy   = cyRef.current
    const uri  = selectedUriRef.current
    const node = cy && uri ? cy.getElementById(uri) : null
    if (!node || node.empty()) {
      setActionNode(prev => (prev === null ? prev : null))
      return
    }
    const pos  = node.renderedPosition()
    const r    = node.renderedOuterWidth() / 2
    const next = {
      uri,
      x: Math.round(pos.x + r + 3), // 노드 오른쪽에 위아래로 놓는다
      y: Math.round(pos.y),
      canExpand: node.data('hidden') > 0 || node.data('hiddenEdges') > 0,
      expanded:  expansionsRef.current.has(uri),
    }
    setActionNode(prev =>
      prev && prev.uri === next.uri && prev.x === next.x && prev.y === next.y &&
      prev.canExpand === next.canExpand && prev.expanded === next.expanded
        ? prev : next
    )
  }

  // 애니메이션 없이 배치만 계산한다. fcose 는 기존 노드를 제자리에 고정하고 새 노드만 자리 잡게 한다.
  function runLayoutSync(cy, startPos, eles = cy.elements()) {
    const name = LAYOUTS[layoutIdx.current]
    const viewport = { zoom: cy.zoom(), pan: { ...cy.pan() } }
    const tree = name === 'breadthfirst' ? hierarchyPositions(eles.nodes()) : null
    arcSameRowEdges(cy, tree)
    eles.layout({
      name: tree ? 'preset' : name,
      ...(tree ? { positions: n => tree.get(n.id()), fit: false } : {}),
      animate: false,
      padding: 50,
      nodeDimensionsIncludeLabels: true,
      ...(name === 'fcose'
        ? {
            ...FCOSE_OPTIONS,
            // startPos 가 있으면 그 노드들을 고정, 없으면 처음부터 새로 배치
            ...(startPos
              ? { randomize: false, fixedNodeConstraint: [...startPos].map(([nodeId, position]) => ({ nodeId, position })) }
              : {}),
          }
        : {}),
    }).run()
    cy.viewport(viewport)
  }

  // 호버/눌림 시 노드 크기를 스프링처럼 바꾼다. 기본 크기로 돌아오면 임시 스타일을 걷어낸다.
  function scaleNode(node, k, duration, easing) {
    if (!node || node.removed() || node.hasClass('spawning') || node.hasClass('leaving')) return
    const base = baseSize(node)
    node.scratch('_k', k)
    node.animate(
      { style: { width: base * k, height: base * k } },
      {
        duration: duration * MOTION,
        easing,
        queue: false,
        complete: () => { if (node.scratch('_k') === 1) node.removeStyle('width height') },
      }
    )
  }

  // 선택된 노드의 이웃만 선명하게 두고 나머지는 살짝 흐리게 한다.
  function applyDim() {
    const cy = cyRef.current
    if (!cy || cy.destroyed()) return
    const centerId = selectedUriRef.current // 호버만으로는 흐리게 하지 않는다 (번쩍임 방지)
    const center   = centerId ? cy.getElementById(centerId) : null

    const els = cy.elements().not('.spawning').not('.leaving')
    clearTimeout(fadeTimerRef.current)
    els.addClass('fade')
    // transition 클래스가 먼저 적용된 뒤 dim 을 토글해야 서서히 바뀐다.
    requestAnimationFrame(() => {
      if (cyRef.current !== cy || cy.destroyed()) return
      // 고른 노드의 둘레, 없으면 고른 속성의 연결을 남기고 나머지를 흐리게 한다.
      // 둘레에 놓인 인스턴스끼리의 관계선도 함께 남긴다.
      const around = center?.nonempty() ? center.closedNeighborhood() : null
      const hood = around
        ? around.union(around.nodes().edgesWith(around.nodes()).filter(e => e.id().startsWith('as_')))
        : highlightRef.current?.reduce((acc, id) => acc.union(cy.getElementById(id)), cy.collection())
      if (!hood) {
        els.removeClass('dim')
      } else {
        els.not(hood).addClass('dim')
        els.intersection(hood).removeClass('dim')
      }
    })
    fadeTimerRef.current = setTimeout(() => {
      if (cyRef.current === cy && !cy.destroyed()) cy.elements().removeClass('fade')
    }, 320)
  }

  // 재배치: 확장/선택 상태는 그대로 두고 현재 보이는 노드 전체의 위치만 다시 계산한다.
  const handleRelayout = () => {
    const cy = cyRef.current
    if (!cy || busyRef.current) return
    if (!cy.nodes().length) { showToast('정렬할 그래프가 없습니다'); return }

    // 애니메이션 없이 새 배치를 계산하고 겹침을 풀어 목표 위치를 얻은 뒤, 현재 위치에서 목표로 부드럽게 이동한다.
    const gen = genRef.current
    const startPos = new Map(cy.nodes().map(n => [n.id(), { ...n.position() }]))
    spreadRef.current = null // 새로 정렬한 자리가 기준이 된다
    runLayoutSync(cy)
    const pos = new Map(cy.nodes().map(n => [n.id(), { ...n.position() }]))
    separate(pos, new Set(pos.keys()), null)
    cy.nodes().forEach(n => n.position(startPos.get(n.id())))

    busyRef.current = true
    cy.nodes().forEach(n => n.animate({ position: pos.get(n.id()) }, { duration: 600 * MOTION, easing: 'ease-in-out-cubic' }))
    const xs = [...pos.values()].map(p => p.x), ys = [...pos.values()].map(p => p.y)
    const x1 = Math.min(...xs) - 50, y1 = Math.min(...ys) - 40
    focusCamera(cy, { x1, y1, w: Math.max(...xs) + 50 - x1, h: Math.max(...ys) + 60 - y1 }, true)
    setTimeout(() => {
      if (genRef.current !== gen) return
      busyRef.current = false
      updateActionNode()
    }, 600 * MOTION + 100)
  }

  const handleResetView = () => {
    cyRef.current?.stop()
    clearGraph()
    onReset()
  }

  function runLayout(cy, name) {
    const layoutName = name || LAYOUTS[layoutIdx.current]
    cy.edges().forEach(e => e.scratch('bent', false))  // 다시 정렬하면 손으로 고친 곡선도 처음으로
    const tree = layoutName === 'breadthfirst' ? hierarchyPositions(cy.nodes()) : null
    arcSameRowEdges(cy, tree)
    cy.layout({
      name: tree ? 'preset' : layoutName,
      ...(tree ? { positions: n => tree.get(n.id()) } : {}),
      animate: true,
      animationDuration: 450 * MOTION,
      animationEasing: 'ease-out-cubic',
      padding: 50,
      nodeDimensionsIncludeLabels: true,
      ...(layoutName === 'fcose' ? FCOSE_OPTIONS : {}),
    }).run()
  }

  const handleFit = () => { cyRef.current?.fit(undefined, 40) }

  const handleSelectLayout = (name) => {
    setOpenMenu(null)
    if (name === curLayout) return
    layoutIdx.current = LAYOUTS.indexOf(name)
    setCurLayout(name)
    if (cyRef.current?.elements().length) runLayout(cyRef.current)
  }

  // 전체 그래프는 Class 와 속성만 그린다. 인스턴스를 켜 두었으면 잠시 끄고, 초기화하면 되돌린다.
  const handleFullGraph = () => {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    if (!cy || !ont) return

    if (showInstancesRef.current) {
      restoreInstancesRef.current = true
      showInstancesRef.current = false
      setShowInstances(false)
    }
    selectedUriRef.current = null
    buildFullGraph(cy, ont)
    fullViewRef.current = true
    showToast('전체 그래프를 표시합니다')
  }

  // 그래프를 다시 그리지 않는다. 켜면 부분 그래프는 그대로 두고(더블클릭할 때 펼쳐짐) 전체 그래프에는
  // 바로 붙인다. 끄면 인스턴스만 걷어낸다.
  const handleToggleInstances = () => {
    if (busyRef.current) return
    const next = !showInstancesRef.current
    showInstancesRef.current = next
    setShowInstances(next)
    setScopeMenu(null)
    restoreInstancesRef.current = false // 직접 고른 값이 우선

    if (!cyRef.current || !ontologyRef.current) return
    if (!next) removeInstances()
    else if (fullViewRef.current) attachInstances()
    else {
      refreshHidden()
      updateActionNode()
    }
  }

  // 화면 가운데를 기준으로 확대/축소
  const handleZoom = (factor) => {
    const cy = cyRef.current
    if (!cy) return
    cy.stop()
    cy.animate(
      { zoom: { level: Math.min(cy.maxZoom(), Math.max(cy.minZoom(), cy.zoom() * factor)), renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } } },
      { duration: 220 * MOTION, easing: 'ease-out-cubic' }
    )
  }

  // 전체화면에 들어가면 도구줄을 잠깐 보여준 뒤 접는다.
  useEffect(() => {
    if (!fullscreen) return
    showBar()
    hideBar(900)
    return () => clearTimeout(barTimerRef.current)
  }, [fullscreen]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectColor = (mode) => {
    setOpenMenu(null)
    setColorMode(mode)
  }


  return (
    <div className={fullscreen ? 'graph-area graph-area--full' : 'graph-area'}>
      {fullscreen && <div className="gt-hotzone" onMouseEnter={showBar} onMouseLeave={() => hideBar(400)} />}
      <div className={`graph-toolbar${barShown || openMenu ? ' is-shown' : ''}`} ref={toolbarRef}
           onMouseEnter={fullscreen ? showBar : undefined} onMouseLeave={fullscreen ? () => hideBar(500) : undefined}>
        {fullscreen && (
          <button className="gt-handle" title="도구줄 펼치기" aria-label="도구줄 펼치기" onClick={showBar}>
            <Icon name="chevron" size={12} />
          </button>
        )}
        <div className="gt-group">
          <button className="gt-row" onClick={handleFit} disabled={!ontology}
                  title="화면 크기에 맞게 보기">
            <Icon name="fit" /><span className="gt-row-label">화면 맞춤</span>
          </button>
          <button className="gt-row" onClick={handleRelayout} disabled={!ontology}
                  title="펼친 상태를 유지한 채 위치만 다시 정렬">
            <Icon name="relayout" /><span className="gt-row-label">다시 정렬</span>
          </button>
          <button className="gt-row" onClick={handleResetView} disabled={!ontology}
                  title="그래프를 비우고 선택을 해제">
            <Icon name="reset" /><span className="gt-row-label">초기화</span>
          </button>
        </div>

        <div className="gt-group">
          <div className="gt-menu-wrap">
            <button className={`gt-row${openMenu === 'layout' ? ' gt-row--active' : ''}`}
                    aria-expanded={openMenu === 'layout'} disabled={!ontology}
                    title="정렬 방식 선택"
                    onClick={() => setOpenMenu(m => (m === 'layout' ? null : 'layout'))}>
              <Icon name="layout" /><span className="gt-row-label">정렬 방식</span>
              <span className="gt-value">{LAYOUT_INFO[curLayout].label}</span>
            </button>
            {openMenu === 'layout' && (
              <div className="gt-menu" role="menu">
                {LAYOUTS.map(name => (
                  <button key={name} role="menuitemradio" aria-checked={name === curLayout}
                          className={`gt-option${name === curLayout ? ' gt-option--on' : ''}`}
                          onClick={() => handleSelectLayout(name)}>
                    <span className="gt-option-check">{name === curLayout && <Icon name="check" size={14} />}</span>
                    <span className="gt-option-text">
                      <span className="gt-option-title">{LAYOUT_INFO[name].label}</span>
                      <span className="gt-option-desc">{LAYOUT_INFO[name].desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="gt-menu-wrap">
            <button className={`gt-row${openMenu === 'color' ? ' gt-row--active' : ''}`}
                    aria-expanded={openMenu === 'color'} disabled={!ontology}
                    title="색상 구분 선택"
                    onClick={() => setOpenMenu(m => (m === 'color' ? null : 'color'))}>
              <Icon name="palette" /><span className="gt-row-label">색상</span>
              <span className="gt-value">{COLOR_MODE_INFO[colorMode].label}</span>
            </button>
            {openMenu === 'color' && (
              <div className="gt-menu" role="menu">
                {COLOR_MODES.map(mode => (
                  <button key={mode} role="menuitemradio" aria-checked={mode === colorMode}
                          className={`gt-option${mode === colorMode ? ' gt-option--on' : ''}`}
                          onClick={() => handleSelectColor(mode)}>
                    <span className="gt-option-check">{mode === colorMode && <Icon name="check" size={14} />}</span>
                    <span className="gt-option-text">
                      <span className="gt-option-title">{COLOR_MODE_INFO[mode].label}</span>
                      <span className="gt-option-desc">{COLOR_MODE_INFO[mode].desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="gt-menu-wrap">
            <button className={`gt-row${openMenu === 'lang' ? ' gt-row--active' : ''}`}
                    aria-expanded={openMenu === 'lang'} disabled={!ontology}
                    title="목록, 상세, 그래프에 보이는 이름을 고릅니다"
                    onClick={() => setOpenMenu(m => (m === 'lang' ? null : 'lang'))}>
              <Icon name="text" /><span className="gt-row-label">이름 표시</span>
              <span className="gt-value">{langInfo(lang).label}</span>
            </button>
            {openMenu === 'lang' && (
              <div className="gt-menu" role="menu">
                {sortedLangCodes(availableLangs || []).map(code => (
                  <button key={code} role="menuitemradio" aria-checked={code === lang}
                          className={`gt-option${code === lang ? ' gt-option--on' : ''}`}
                          onClick={() => { setOpenMenu(null); onLangChange(code) }}>
                    <span className="gt-option-check">{code === lang && <Icon name="check" size={14} />}</span>
                    <span className="gt-option-text">
                      <span className="gt-option-title">{langInfo(code).label}</span>
                      <span className="gt-option-desc">{langInfo(code).desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="gt-group">
          {hasInstances && (
            <button className={`gt-row${showInstances ? ' gt-row--active' : ''}`} aria-pressed={showInstances}
                    onClick={handleToggleInstances}
                    title={showInstances ? '그래프에서 인스턴스 숨기기' : '그래프에 인스턴스 보이기'}>
              <Icon name="instance" /><span className="gt-row-label">인스턴스</span>
              <span className="gt-value">{showInstances ? 'on' : 'off'}</span>
            </button>
          )}
          <button className="gt-row"
                  onClick={handleFullGraph} disabled={!ontology}
                  title="모든 클래스와 관계 보기">
            <Icon name="graph" />
            <span className="gt-row-label">전체 그래프</span>
          </button>
        </div>
      </div>

      <div className="graph-stage">
        <div ref={containerRef} className="cy-container" />

        {!hasGraph && (
          <div className="graph-placeholder">
            <div className="graph-placeholder-icon">
              <svg width="52" height="52" viewBox="0 0 52 52" fill="none">
                <circle cx="26" cy="10" r="5"  stroke="currentColor" strokeWidth="1.5" opacity=".3"/>
                <circle cx="9"  cy="38" r="5"  stroke="currentColor" strokeWidth="1.5" opacity=".3"/>
                <circle cx="43" cy="38" r="5"  stroke="currentColor" strokeWidth="1.5" opacity=".3"/>
                <circle cx="26" cy="26" r="3.5" stroke="currentColor" strokeWidth="1.5" opacity=".18"/>
                <line x1="26" y1="15" x2="26"  y2="22.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".25"/>
                <line x1="23"  y1="29" x2="13"  y2="34"  stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".25"/>
                <line x1="29"  y1="29" x2="39"  y2="34"  stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".25"/>
              </svg>
            </div>
            <p>클래스를 선택하면 관계 그래프가 표시됩니다</p>
          </div>
        )}

        {actionNode && (
          <div className={`node-actions${actionNode.uri === pointedId ? ' is-visible' : ''}`}
               key={actionNode.uri} style={{ left: actionNode.x, top: actionNode.y }}
               onMouseEnter={() => pointAt(actionNode.uri)} onMouseLeave={unpoint}>
            {actionNode.canExpand && (
              <button className="node-action-btn" title="펼치기" onClick={() => { setPointedId(null); expandNode(actionNode.uri) }}>＋</button>
            )}
            {actionNode.expanded && (
              <button className="node-action-btn node-action-btn--collapse" title="접기" onClick={() => { setPointedId(null); collapseNode(actionNode.uri) }}>－</button>
            )}
          </div>
        )}

        {scopeMenu && (
          <ScopeMenu menu={scopeMenu} onToggle={toggleScope} onClose={closeScopeMenu} />
        )}

        <div className="graph-zoom">
          <button className="graph-zoom-btn" title="확대" aria-label="확대" disabled={!ontology} onClick={() => handleZoom(1.3)}>
            <Icon name="plus" size={15} />
          </button>
          <button className="graph-zoom-btn" title="축소" aria-label="축소" disabled={!ontology} onClick={() => handleZoom(1 / 1.3)}>
            <Icon name="minus" size={15} />
          </button>
          <button className="graph-zoom-btn" onClick={onToggleFullscreen}
                  title={fullscreen ? '전체화면 나가기 (Esc)' : '전체화면'} aria-label={fullscreen ? '전체화면 나가기' : '전체화면'}>
            <Icon name={fullscreen ? 'shrink' : 'expand'} size={15} />
          </button>
        </div>

        <div className="graph-info" ref={legendRef}>
          {infoOpen && (
            <div className="legend-info-pop" role="dialog" aria-label="도움말">
              <div className="legend-pop-section">
                <div className="legend-section-title">표시</div>
                <div className="legend-pop-row"><span className="legend-more">+N</span>숨겨진 연결 항목 수</div>
              </div>
              <div className="legend-pop-section">
                <div className="legend-section-title">사용 방법</div>
                {TOUCH ? (
                  <>
                    <div className="legend-tip"><b>탭</b>선택하고 상세 보기</div>
                    <div className="legend-tip"><b>두 번 탭</b>펼치기 / 접기</div>
                    <div className="legend-tip"><b>길게 누르기</b>펼칠 범위 고르기</div>
                    <div className="legend-tip"><b>두 손가락</b>확대 / 축소</div>
                    <div className="legend-tip"><b>빈 곳 탭</b>선택 해제</div>
                  </>
                ) : (
                  <>
                    <div className="legend-tip"><b>클릭</b>선택하고 상세 보기</div>
                    <div className="legend-tip"><b>더블클릭</b>펼치기 / 접기</div>
                    <div className="legend-tip"><b>우클릭</b>펼칠 범위 고르기</div>
                    <div className="legend-tip"><b>빈 곳 클릭</b>선택 해제</div>
                  </>
                )}
              </div>
              <div className="legend-pop-section legend-pop-legend">
                <div className="legend-section-title">범례</div>
                <div className="legend-item"><span className="legend-dot legend-dot--focus" />선택한 Class</div>
                <div className="legend-item"><span className="legend-dot legend-dot--linked" />연결된 Class</div>
                {hasInstances && <div className="legend-item"><span className="legend-dot legend-dot--instance" />Instance</div>}
                <div className="legend-item"><span className="legend-line" />Object Property</div>
                {hasDataProps && <div className="legend-item"><span className="legend-line legend-line--data" />Data Property</div>}
                {hasDataProps && <div className="legend-item"><span className="legend-dot legend-dot--datatype" />Datatype</div>}
                <div className="legend-item"><span className="legend-dashed" />SubClassOf</div>
                {hasInstances && <div className="legend-item"><span className="legend-line legend-line--type" />type</div>}
              </div>
            </div>
          )}
          <button className={`legend-info-btn${infoOpen ? ' is-on' : ''}`} aria-expanded={infoOpen}
                  title="도움말" aria-label="도움말" onClick={() => setInfoOpen(v => !v)}>
            <Icon name="info" size={14} />
          </button>
        </div>

        <div className="graph-legend">
          <div className="legend-item"><span className="legend-dot legend-dot--focus" />선택한 Class</div>
          <div className="legend-item"><span className="legend-dot legend-dot--linked" />연결된 Class</div>
          {hasInstances && <div className="legend-item"><span className="legend-dot legend-dot--instance" />Instance</div>}
          <div className="legend-item"><span className="legend-line" />Object Property</div>
          {hasDataProps && <div className="legend-item"><span className="legend-line legend-line--data" />Data Property</div>}
          {hasDataProps && <div className="legend-item"><span className="legend-dot legend-dot--datatype" />Datatype</div>}
          <div className="legend-item"><span className="legend-dashed" />SubClassOf</div>
          {hasInstances && <div className="legend-item"><span className="legend-line legend-line--type" />type</div>}
        </div>
      </div>
    </div>
  )
}
