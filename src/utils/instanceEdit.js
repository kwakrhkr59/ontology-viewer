import { DataFactory } from 'n3'

const { namedNode, literal, quad } = DataFactory

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type'
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label'
const RDFS_COMMENT = 'http://www.w3.org/2000/01/rdf-schema#comment'
const SKOS_PREF = 'http://www.w3.org/2004/02/skos/core#prefLabel'

// 인스턴스의 편집 모델: 편집기에서 고치는 부분만 담는다. (타입과 IRI 값, 그 밖의 트리플은 그대로 둔다)
export function editModel(inst) {
  return {
    labels:   inst.labels.filter(l => !l.derived),
    comments: inst.comments,
    values:   inst.values.filter(v => !v.iri),
    out:      inst.out,
  }
}

const textOf = (list, p) => list.map(t => ({ ...t, p: t.p ?? p }))

// 한 인스턴스를 편집한 결과를 반영한 새 instances / extra 를 만든다. 원본은 건드리지 않는다.
//   - extra(내보낼 때 쓰는 원문 트리플)에서 이 인스턴스의 이름·설명·값·관계만 새로 쓰고, 나머지는 그대로 둔다.
export function applyInstanceEdit(ont, uri, next) {
  const old = ont.instances[uri]
  const subject = namedNode(uri)

  const labels   = textOf(next.labels, RDFS_LABEL)
  const comments = textOf(next.comments, RDFS_COMMENT)
  const values   = next.values
  const out      = next.out

  const isEditable = q =>
    q.subject.value === uri && q.predicate.value !== RDF_TYPE && (
      q.predicate.value === RDFS_LABEL || q.predicate.value === RDFS_COMMENT ||
      q.predicate.value.endsWith('definition') ||
      q.object.termType === 'Literal' ||
      (q.object.termType === 'NamedNode' && !!ont.instances[q.object.value]))

  const lit = ({ value, lang, dt }) => literal(value, lang || (dt ? namedNode(dt) : undefined))
  const fresh = [
    ...labels.map(l => quad(subject, namedNode(l.p), lit(l))),
    ...comments.map(c => quad(subject, namedNode(c.p), lit(c))),
    ...values.map(v => quad(subject, namedNode(v.p), lit(v))),
    ...out.map(r => quad(subject, namedNode(r.p), namedNode(r.id))),
  ]

  // 처음 있던 자리에 새로 쓴다. (없으면 끝에 붙인다)
  const extra = []
  let placed = false
  ont.extra.forEach(q => {
    if (!isEditable(q)) { extra.push(q); return }
    if (!placed) { extra.push(...fresh); placed = true }
  })
  if (!placed) extra.push(...fresh)

  // 화면에서 쓰는 값. 이름은 rdfs:label 이 없으면 skos:prefLabel 을 쓴다.
  const prefs = values.filter(v => v.p === SKOS_PREF).map(v => ({ value: v.value, lang: v.lang ?? '', derived: true }))
  const inst = {
    ...old,
    labels: labels.length ? labels : prefs,
    comments,
    values: [...values, ...old.values.filter(v => v.iri)],
    out,
    in: [...old.in],
  }

  // 관계가 바뀐 상대방의 들어오는 관계(in)도 맞춘다.
  const instances = { ...ont.instances, [uri]: inst }
  const key = r => `${r.p} ${r.id}`
  const before = new Map(old.out.map(r => [key(r), r]))
  const after  = new Map(out.map(r => [key(r), r]))
  const touch = id => {
    if (!instances[id]) return null
    if (instances[id] === ont.instances[id]) instances[id] = { ...instances[id], in: [...instances[id].in] }
    return instances[id]
  }
  before.forEach((r, k) => {
    if (after.has(k)) return
    const target = touch(r.id)
    if (target) target.in = target.in.filter(i => !(i.p === r.p && i.id === uri))
  })
  after.forEach((r, k) => {
    if (before.has(k)) return
    const target = touch(r.id)
    if (target && !target.in.some(i => i.p === r.p && i.id === uri)) target.in.push({ p: r.p, id: uri })
  })

  return { instances, extra }
}

const withType = (instancesOf, cls, uri) => ({ ...instancesOf, [cls]: [...(instancesOf[cls] ?? []), uri] })
const withoutType = (instancesOf, cls, uri) => {
  const rest = (instancesOf[cls] ?? []).filter(u => u !== uri)
  const next = { ...instancesOf }
  if (rest.length) next[cls] = rest
  else delete next[cls]
  return next
}

// 새 인스턴스를 만든다. 타입, 이름, 설명을 원문 트리플에도 함께 써 둔다.
export function createInstance(ont, { uri, labels, comments, types }) {
  const subject = namedNode(uri)
  const lit = ({ value, lang }) => literal(value, lang || undefined)
  const quads = [
    ...types.map(t => quad(subject, namedNode(RDF_TYPE), namedNode(t))),
    ...labels.map(l => quad(subject, namedNode(RDFS_LABEL), lit(l))),
    ...comments.map(c => quad(subject, namedNode(RDFS_COMMENT), lit(c))),
  ]
  const inst = {
    uri, types,
    labels:   labels.map(l => ({ ...l, p: RDFS_LABEL })),
    comments: comments.map(c => ({ ...c, p: RDFS_COMMENT })),
    values: [], out: [], in: [],
  }
  let instancesOf = ont.instancesOf
  types.forEach(t => { instancesOf = withType(instancesOf, t, uri) })
  return { instances: { ...ont.instances, [uri]: inst }, instancesOf, extra: [...ont.extra, ...quads] }
}

// 인스턴스를 지운다. 이 인스턴스를 가리키거나 이 인스턴스에서 나가는 관계도 함께 걷어낸다.
export function removeInstance(ont, uri) {
  const inst = ont.instances[uri]
  const instances = { ...ont.instances }
  delete instances[uri]
  const copy = id => {
    if (!instances[id]) return null
    if (instances[id] === ont.instances[id]) instances[id] = { ...instances[id] }
    return instances[id]
  }
  inst.out.forEach(({ p, id }) => {
    const t = copy(id)
    if (t) t.in = t.in.filter(i => !(i.p === p && i.id === uri))
  })
  inst.in.forEach(({ p, id }) => {
    const s = copy(id)
    if (s) s.out = s.out.filter(o => !(o.p === p && o.id === uri))
  })
  let instancesOf = ont.instancesOf
  inst.types.forEach(t => { instancesOf = withoutType(instancesOf, t, uri) })
  const extra = ont.extra.filter(q => q.subject.value !== uri && !(q.object.termType === 'NamedNode' && q.object.value === uri))
  return { instances, instancesOf, extra }
}

// 소속 Class 를 바꾼다. rdf:type 트리플만 새로 쓰고 owl:NamedIndividual 등은 그대로 둔다.
export function setInstanceTypes(ont, uri, types) {
  const old = ont.instances[uri]
  const had = new Set(old.types)
  const fresh = types.map(t => quad(namedNode(uri), namedNode(RDF_TYPE), namedNode(t)))
  const extra = []
  let placed = false
  ont.extra.forEach(q => {
    const isType = q.subject.value === uri && q.predicate.value === RDF_TYPE && had.has(q.object.value)
    if (!isType) { extra.push(q); return }
    if (!placed) { extra.push(...fresh); placed = true }
  })
  if (!placed) extra.push(...fresh)
  let instancesOf = ont.instancesOf
  old.types.filter(t => !types.includes(t)).forEach(t => { instancesOf = withoutType(instancesOf, t, uri) })
  types.filter(t => !had.has(t)).forEach(t => { instancesOf = withType(instancesOf, t, uri) })
  return { instances: { ...ont.instances, [uri]: { ...old, types } }, instancesOf, extra }
}
