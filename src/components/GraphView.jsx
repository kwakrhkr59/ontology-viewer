import { useRef, useEffect, useLayoutEffect, useCallback, useState, useMemo } from 'react'
import cytoscape from 'cytoscape'
import fcose from 'cytoscape-fcose'
import { getDisplayName, shorten } from '../utils/ttlParser'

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
const COLOR_MODE_LABELS = { none: '색상 · 없음', root: '색상 · 루트', tree: '색상 · 트리' }
const DEFAULT_STYLE = { bg: '#FFFFFF', border: '#10B981' }
const FULL_GRAPH_WARN_THRESHOLD = 150
const EXPAND_CONFIRM_THRESHOLD = 20 // 한 번에 추가되는 노드가 이 수를 넘으면 재확인
const BASE_OWNER = '__base__'      // 최초 뷰(선택/전체 그래프)에서 그려진 요소의 소유자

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

export default function GraphView({ ontology, selectedItem, onSelectClass, onSelectProperty, showToast, lang }) {
  const containerRef        = useRef(null)
  const cyRef               = useRef(null)
  const layoutIdx           = useRef(0)
  const ontologyRef         = useRef(ontology)
  const langRef             = useRef(lang)
  const currentView         = useRef(null)
  const onSelectPropertyRef = useRef(onSelectProperty)
  const showToastRef        = useRef(showToast)
  const selectedUriRef      = useRef(null)   // 확장/접기 버튼을 붙일 노드
  const ownersRef           = useRef(new Map())      // 요소 id -> 그 요소를 필요로 하는 확장 노드 uri 집합
  const expansionsRef       = useRef(new Map())      // 확장된 노드 uri -> 그 확장이 필요로 하는 요소 id 집합
  const pendingExpandRef    = useRef(null)           // 대량 확장 재확인 대기 중인 노드

  const [colorMode, setColorMode]                       = useState('none')
  const [curLayout, setCurLayout]                       = useState(LAYOUTS[0])
  const [awaitingFullGraphConfirm, setAwaitingFullGraphConfirm] = useState(false)
  const [legendOpen, setLegendOpen]                     = useState(true)
  const [actionNode, setActionNode]                     = useState(null)

  useEffect(() => { ontologyRef.current = ontology }, [ontology])
  useEffect(() => { langRef.current = lang }, [lang])
  useEffect(() => { onSelectPropertyRef.current = onSelectProperty }, [onSelectProperty])
  useEffect(() => { showToastRef.current = showToast }, [showToast])

  const { map: colorMap, roots } = useMemo(
    () => buildColorMap(ontology, colorMode),
    [ontology, colorMode]
  )
  const colorMapRef = useRef(colorMap)
  useEffect(() => { colorMapRef.current = colorMap }, [colorMap])

  // ── Cytoscape 초기화 ──────────────────────────────────────
  useLayoutEffect(() => {
    if (!containerRef.current) return

    const cy = cytoscape({
      container: containerRef.current,
      style: CY_STYLE,
      layout: { name: 'preset' },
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

    cy.on('tap', 'node', e => {
      const id = e.target.id()
      if (ontologyRef.current?.classes[id]) onSelectClass(id)
    })

    // 더블탭: 확장할 이웃이 있으면 확장, 없고 확장된 상태면 접기
    cy.on('dbltap', 'node', e => {
      const id = e.target.id()
      if (!ontologyRef.current?.classes[id]) return
      toggleExpand(id)
    })

    // 선택 노드 옆의 확장/접기 버튼이 팬·줌·배치 변화를 따라가도록 위치 갱신
    cy.on('render', updateActionNode)

    cy.on('tap', 'edge', e => {
      if (e.target.hasClass('subclass')) return
      const propUri = e.target.data('propUri')
      if (propUri && ontologyRef.current?.objectProperties[propUri]) {
        onSelectPropertyRef.current(propUri, 'objectProperty')
      }
    })

    const ro = new ResizeObserver(() => { cy.resize(); cy.fit(undefined, 40) })
    ro.observe(containerRef.current)

    return () => {
      ro.disconnect()
      container.removeEventListener('wheel', handleWheel)
      cy.destroy()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── colorMode / lang 변경 시 배치는 유지하고 표시만 갱신 ──
  useEffect(() => {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    if (!cy || !ont) return

    cy.nodes().forEach(node => node.data(makeNodeData(node.id(), ont)))
    cy.edges('[propUri]').forEach(edge => {
      const uri  = edge.data('propUri')
      const prop = ont.objectProperties[uri] ?? ont.dataProperties[uri]
      if (prop) edge.data('label', getDisplayName(prop, langRef.current))
    })
  }, [colorMap, lang]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── 선택 항목 변경 ─────────────────────────────────────────
  useEffect(() => {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    if (!cy || !ont || !selectedItem) return

    // 그래프 안에서 고른 항목은 그래프를 유지한 채 강조/버튼 위치만 바꾼다.
    if (selectedItem.fromGraph) {
      if (selectedItem.type === 'class') {
        const node = cy.getElementById(selectedItem.uri)
        if (node.nonempty()) {
          cy.nodes().removeClass('focus')
          node.addClass('focus')
          selectedUriRef.current = selectedItem.uri
          updateActionNode()
          return
        }
      } else {
        selectedUriRef.current = null
        updateActionNode()
        return
      }
    }

    if (selectedItem.type === 'class') {
      currentView.current = { type: 'class', uri: selectedItem.uri }
      selectedUriRef.current = selectedItem.uri
      buildClassGraph(cy, ont, selectedItem.uri)
    } else {
      currentView.current = { type: 'prop', uri: selectedItem.uri, propType: selectedItem.type }
      selectedUriRef.current = null
      buildPropGraph(cy, ont, selectedItem.uri, selectedItem.type)
    }
  }, [selectedItem])

  // ── ontology 교체 시 초기화 ────────────────────────────────
  useEffect(() => {
    cyRef.current?.elements().remove()
    currentView.current = null
    selectedUriRef.current = null
    ownersRef.current.clear()
    expansionsRef.current.clear()
    pendingExpandRef.current = null
    setActionNode(null)
    setAwaitingFullGraphConfirm(false)
  }, [ontology])

  // ── 노드 데이터 생성 ──────────────────────────────────────
  function makeNodeData(u, ont) {
    const c     = ont.classes[u]
    const color = colorMapRef.current.get(u) ?? DEFAULT_STYLE
    return {
      id:          u,
      label:       c ? getDisplayName(c, langRef.current) : shorten(u, ont.prefixes),
      bgColor:     color.bg,
      borderColor: color.border,
    }
  }

  // ── 그래프 빌더 ───────────────────────────────────────────
  // 클래스 한 개의 1-hop 이웃(상위/하위/관계 클래스)과 연결 간선을 모은다.
  // 간선 id 는 어느 쪽 노드에서 모아도 같도록 방향 중립적으로 만든다.
  function collectNeighbors(ont, uri) {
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

    nodeIds.delete(uri)
    return { nodeIds, edges: [...edges.values()] }
  }

  function buildClassGraph(cy, ont, uri) {
    if (!ont.classes[uri]) return

    const { nodeIds, edges } = collectNeighbors(ont, uri)
    const nodes = [{ data: makeNodeData(uri, ont), classes: 'focus' }]
    nodeIds.forEach(id => nodes.push({ data: makeNodeData(id, ont) }))

    applyGraph(cy, [...nodes, ...edges])
  }

  function buildPropGraph(cy, ont, uri, type) {
    const prop = type === 'objectProperty'
      ? ont.objectProperties[uri]
      : ont.dataProperties[uri]
    if (!prop || !prop.domains.length) return

    const label = getDisplayName(prop, langRef.current)
    const nodes = new Map()
    const edges = []

    prop.domains.forEach(d => {
      if (!nodes.has(d))
        nodes.set(d, { data: makeNodeData(d, ont), classes: 'focus' })
    })
    prop.ranges.forEach(r => {
      if (!nodes.has(r))
        nodes.set(r, { data: makeNodeData(r, ont) })
    })
    prop.domains.forEach(d =>
      prop.ranges.forEach(r => {
        edges.push({ data: { id: `${uri}_${d}_${r}`, source: d, target: r, label, propUri: uri } })
      })
    )

    applyGraph(cy, [...nodes.values(), ...edges])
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

    applyGraph(cy, [...nodes.values(), ...edges])
  }

  function applyGraph(cy, elements) {
    cy.elements().remove()
    expansionsRef.current.clear()
    ownersRef.current.clear()
    pendingExpandRef.current = null

    cy.add(elements)
    cy.elements().forEach(el => ownersRef.current.set(el.id(), new Set([BASE_OWNER])))
    refreshHidden()
    runLayout(cy)
    updateActionNode()
  }

  // ── 확장 / 접기 ───────────────────────────────────────────
  // 각 노드에 아직 그래프에 없는 이웃이 몇 개인지 기록한다. (라벨의 +N, 확장 버튼 활성화에 사용)
  function refreshHidden() {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    if (!cy || !ont) return
    cy.batch(() => {
      cy.nodes().forEach(node => {
        const { nodeIds, edges } = collectNeighbors(ont, node.id())
        let hidden = 0
        nodeIds.forEach(id => { if (cy.getElementById(id).empty()) hidden++ })
        const hiddenEdges = edges.filter(e => cy.getElementById(e.data.id).empty()).length
        node.data({ hidden, hiddenEdges })
      })
    })
  }

  function expandNode(uri) {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    const node = cy?.getElementById(uri)
    if (!cy || !ont || !node || node.empty()) return

    const { nodeIds, edges } = collectNeighbors(ont, uri)
    const newNodeIds = [...nodeIds].filter(id => cy.getElementById(id).empty())
    const newEdges   = edges.filter(e => cy.getElementById(e.data.id).empty())

    if (!newNodeIds.length && !newEdges.length) {
      showToastRef.current('확장할 이웃이 없습니다')
      return
    }

    if (newNodeIds.length > EXPAND_CONFIRM_THRESHOLD && pendingExpandRef.current !== uri) {
      pendingExpandRef.current = uri
      showToastRef.current(`이웃 ${newNodeIds.length}개 — 다시 누르면 확장합니다`)
      return
    }
    pendingExpandRef.current = null

    // 새 노드는 확장한 노드 주변 원 위에 놓고, 기존 노드는 제자리에 고정한 채 배치한다.
    const existingIds = cy.nodes().map(n => n.id())
    const center = node.position()
    const radius = 120
    const added = newNodeIds.map((id, i) => {
      const angle = (2 * Math.PI * i) / newNodeIds.length
      return {
        data: makeNodeData(id, ont),
        position: { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) },
      }
    })
    cy.add([...added, ...newEdges])

    // 이 확장이 필요로 하는 모든 요소(이미 있던 것 포함)의 소유자로 등록
    const ids = new Set([...nodeIds, ...edges.map(e => e.data.id)])
    ids.forEach(id => {
      if (!ownersRef.current.has(id)) ownersRef.current.set(id, new Set())
      ownersRef.current.get(id).add(uri)
    })
    expansionsRef.current.set(uri, ids)
    node.addClass('expanded')

    refreshHidden()
    runExpandLayout(cy, uri, existingIds)
    updateActionNode()
  }

  function collapseNode(uri) {
    const cy  = cyRef.current
    const ids = expansionsRef.current.get(uri)
    if (!cy || !ids) return
    expansionsRef.current.delete(uri)
    cy.getElementById(uri).removeClass('expanded')

    // 다른 확장/기본 뷰가 필요로 하지 않는 요소만 제거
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

    // 제거되는 노드가 스스로 확장돼 있었다면 그 확장도 함께 접는다.
    orphaned.forEach(id => { if (expansionsRef.current.has(id)) collapseNode(id) })
    cy.remove(orphaned.map(id => cy.getElementById(id)).reduce((acc, el) => acc.union(el), cy.collection()))

    refreshHidden()
    updateActionNode()
  }

  function toggleExpand(uri) {
    const node = cyRef.current?.getElementById(uri)
    if (!node || node.empty()) return
    if (node.data('hidden') > 0 || node.data('hiddenEdges') > 0) expandNode(uri)
    else if (expansionsRef.current.has(uri)) collapseNode(uri)
    else showToastRef.current('확장할 이웃이 없습니다')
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
      x: Math.round(pos.x + r * 0.75),
      y: Math.round(pos.y - r * 0.75),
      canExpand: node.data('hidden') > 0 || node.data('hiddenEdges') > 0,
      expanded:  expansionsRef.current.has(uri),
    }
    setActionNode(prev =>
      prev && prev.uri === next.uri && prev.x === next.x && prev.y === next.y &&
      prev.canExpand === next.canExpand && prev.expanded === next.expanded
        ? prev : next
    )
  }

  // 기존 노드 위치를 고정하고 새 노드만 자리 잡게 한다. (fcose 외 레이아웃은 전체 재배치)
  function runExpandLayout(cy, uri, existingIds) {
    const name = LAYOUTS[layoutIdx.current]
    if (name !== 'fcose') { runLayout(cy); return }

    const layout = cy.layout({
      name: 'fcose',
      animate: true,
      animationDuration: 350,
      padding: 50,
      nodeDimensionsIncludeLabels: true,
      ...FCOSE_OPTIONS,
      randomize: false,
      fixedNodeConstraint: existingIds.map(id => ({ nodeId: id, position: { ...cy.getElementById(id).position() } })),
    })
    // 새로 생긴 이웃이 화면 밖이면 확장한 노드 주변이 보이도록 이동
    layout.one('layoutstop', () => {
      const hood = cy.getElementById(uri).closedNeighborhood()
      const bb = hood.renderedBoundingBox()
      if (bb.x1 < 0 || bb.y1 < 0 || bb.x2 > cy.width() || bb.y2 > cy.height()) {
        cy.animate({ fit: { eles: hood, padding: 60 }, duration: 300 })
      }
    })
    layout.run()
  }

  const handleResetView = () => {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    const view = currentView.current
    if (!cy || !ont || !view) return
    if (view.type === 'class') buildClassGraph(cy, ont, view.uri)
    else if (view.type === 'prop') buildPropGraph(cy, ont, view.uri, view.propType)
    else buildFullGraph(cy, ont)
    selectedUriRef.current = view.type === 'class' ? view.uri : null
    updateActionNode()
  }

  function runLayout(cy, name) {
    const layoutName = name || LAYOUTS[layoutIdx.current]
    cy.layout({
      name: layoutName,
      animate: true,
      animationDuration: 350,
      padding: 50,
      nodeDimensionsIncludeLabels: true,
      ...(layoutName === 'fcose' ? FCOSE_OPTIONS : {}),
    }).run()
  }

  const handleFit = () => { cyRef.current?.fit(undefined, 40) }

  const handleToggleLayout = () => {
    layoutIdx.current = (layoutIdx.current + 1) % LAYOUTS.length
    const name = LAYOUTS[layoutIdx.current]
    setCurLayout(name)
    if (cyRef.current?.elements().length) runLayout(cyRef.current)
    showToast('레이아웃: ' + name)
  }

  const handleFullGraph = useCallback(() => {
    const cy  = cyRef.current
    const ont = ontologyRef.current
    if (!cy || !ont) return

    const nodeCount = Object.keys(ont.classes).length
    if (nodeCount > FULL_GRAPH_WARN_THRESHOLD && !awaitingFullGraphConfirm) {
      setAwaitingFullGraphConfirm(true)
      showToast(`클래스 ${nodeCount}개 — 재클릭하면 전체 그래프 표시`)
      return
    }

    setAwaitingFullGraphConfirm(false)
    currentView.current = { type: 'full' }
    selectedUriRef.current = null
    buildFullGraph(cy, ont)
    showToast('전체 그래프 표시 중')
  }, [showToast, awaitingFullGraphConfirm]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleColorModeToggle = () => {
    setColorMode(prev => {
      const next = COLOR_MODES[(COLOR_MODES.indexOf(prev) + 1) % COLOR_MODES.length]
      showToast(COLOR_MODE_LABELS[next])
      return next
    })
  }

  const treeLegend = colorMode !== 'none' && roots.length > 0
    ? roots.slice(0, 6).map((root, i) => ({
        label: getDisplayName(root, lang),
        color: PALETTE[i % PALETTE.length],
      }))
    : null

  return (
    <div className="graph-area">
      <div ref={containerRef} className="cy-container" />

      {!selectedItem && (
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
        <div className="node-actions" style={{ left: actionNode.x, top: actionNode.y }}>
          {actionNode.canExpand && (
            <button className="node-action-btn" title="이웃 노드 확장 (더블탭)" onClick={() => expandNode(actionNode.uri)}>＋</button>
          )}
          {actionNode.expanded && (
            <button className="node-action-btn node-action-btn--collapse" title="확장한 노드 접기" onClick={() => collapseNode(actionNode.uri)}>－</button>
          )}
        </div>
      )}

      <div className="graph-controls">
        <button className="graph-btn" onClick={handleFit}>전체 보기</button>
        <button className="graph-btn" onClick={handleToggleLayout}>레이아웃: {curLayout}</button>
        {ontology && (
          <button className="graph-btn" onClick={handleResetView}>그래프 초기화</button>
        )}
        {ontology && (
          <button
            className={`graph-btn${awaitingFullGraphConfirm ? ' graph-btn--active' : ''}`}
            onClick={handleFullGraph}
          >
            {awaitingFullGraphConfirm ? '재클릭하여 확인' : '전체 그래프'}
          </button>
        )}
        {ontology && (
          <button
            className={`graph-btn${colorMode !== 'none' ? ' graph-btn--active' : ''}`}
            onClick={handleColorModeToggle}
          >
            {COLOR_MODE_LABELS[colorMode]}
          </button>
        )}
      </div>

      <div className="graph-legend">
        <button className="legend-toggle-btn" onClick={() => setLegendOpen(v => !v)}>
          {legendOpen ? '▾ 범례' : '▸ 범례'}
        </button>
        {legendOpen && treeLegend ? (
          <>
            {treeLegend.map(({ label, color }) => (
              <div className="legend-item" key={label}>
                <div className="legend-dot" style={{ background: color.bg, border: `2px solid ${color.border}` }} />
                {label}
              </div>
            ))}
            {roots.length > 6 && (
              <div className="legend-item" style={{ color: '#99A3BE' }}>+{roots.length - 6}개 루트</div>
            )}
          </>
        ) : legendOpen ? (
          <>
            <div className="legend-item"><div className="legend-dot" style={{ background: '#6366F1', border: '2px solid #6366F1' }} />선택 클래스</div>
            <div className="legend-item"><div className="legend-dot" style={{ background: '#fff', border: '2px solid #10B981' }} />연결 클래스</div>
            <div className="legend-item"><div className="legend-line" style={{ background: '#F59E0B' }} />Object Property</div>
            <div className="legend-item"><div className="legend-dashed" style={{ borderColor: '#CDD4ED' }} />SubClassOf</div>
            <div className="legend-item" style={{ color: '#99A3BE' }}>(+N) 숨은 이웃 · ＋/더블탭으로 확장</div>
          </>
        ) : null}
      </div>
    </div>
  )
}
