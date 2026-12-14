import { Parser, Store } from 'n3'

const XSD_STRING = 'http://www.w3.org/2001/XMLSchema#string'

const R = {
  type:        'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
  label:       'http://www.w3.org/2000/01/rdf-schema#label',
  comment:     'http://www.w3.org/2000/01/rdf-schema#comment',
  subClassOf:  'http://www.w3.org/2000/01/rdf-schema#subClassOf',
  subPropertyOf: 'http://www.w3.org/2000/01/rdf-schema#subPropertyOf',
  domain:      'http://www.w3.org/2000/01/rdf-schema#domain',
  range:       'http://www.w3.org/2000/01/rdf-schema#range',
  Class:       'http://www.w3.org/2002/07/owl#Class',
  rdfsClass:   'http://www.w3.org/2000/01/rdf-schema#Class',
  ObjProp:     'http://www.w3.org/2002/07/owl#ObjectProperty',
  DataProp:    'http://www.w3.org/2002/07/owl#DatatypeProperty',
  AnnProp:     'http://www.w3.org/2002/07/owl#AnnotationProperty',
  inverseOf:   'http://www.w3.org/2002/07/owl#inverseOf',
  Functional:  'http://www.w3.org/2002/07/owl#FunctionalProperty',
  InvFunc:     'http://www.w3.org/2002/07/owl#InverseFunctionalProperty',
  Transitive:  'http://www.w3.org/2002/07/owl#TransitiveProperty',
  Symmetric:   'http://www.w3.org/2002/07/owl#SymmetricProperty',
  Asymmetric:  'http://www.w3.org/2002/07/owl#AsymmetricProperty',
  Reflexive:   'http://www.w3.org/2002/07/owl#ReflexiveProperty',
  Irreflexive: 'http://www.w3.org/2002/07/owl#IrreflexiveProperty',
  unionOf:     'http://www.w3.org/2002/07/owl#unionOf',
  first:       'http://www.w3.org/1999/02/22-rdf-syntax-ns#first',
  rest:        'http://www.w3.org/1999/02/22-rdf-syntax-ns#rest',
  Individual:  'http://www.w3.org/2002/07/owl#NamedIndividual',
  Ontology:    'http://www.w3.org/2002/07/owl#Ontology',
  prefLabel:   'http://www.w3.org/2004/02/skos/core#prefLabel',
  definition:  'http://www.w3.org/2004/02/skos/core#definition',
}

const CHARACTERISTIC_TYPES = new Set([
  R.Functional, R.InvFunc, R.Transitive, R.Symmetric, R.Asymmetric, R.Reflexive, R.Irreflexive,
])

function extractPrefixes(text) {
  const prefixes = {}
  // matches both @prefix and PREFIX (SPARQL style)
  const re = /(?:@prefix|PREFIX)\s+(\w*)\s*:\s*<([^>]+)>/gi
  let m
  while ((m = re.exec(text)) !== null) {
    if (m[1] !== undefined) prefixes[m[1]] = m[2]
  }
  return prefixes
}

export function parseTTLText(text) {
  const prefixes = extractPrefixes(text)

  // Use the synchronous API: parse(string) → Quad[]
  const parser = new Parser()
  let quads
  try {
    quads = parser.parse(text)
  } catch (err) {
    throw new Error('TTL 파싱 오류: ' + err.message)
  }

  const store = new Store()
  store.addQuads(quads)

  const vals = (subj, pred) =>
    store.getQuads(subj, pred, null, null)
      .filter(q => q.object.termType === 'NamedNode')
      .map(q => q.object.value)

  const labelVals = (subj, pred) =>
    store.getQuads(subj, pred, null, null).map(q => ({
      value: q.object.value,
      lang: q.object.language || '',
    }))

  const hasType = (subj, type) =>
    store.countQuads(subj, R.type, type, null) > 0

  // union 으로 풀어 읽은 blank node 들. 내보낼 때 다시 만들어 쓰므로 원문에서는 뺀다.
  const unionNodes = new Set()

  const listMembers = (head) => {
    const members = []
    const seen = new Set()
    let node = head
    while (node && node.termType === 'BlankNode' && !seen.has(node.value)) {
      seen.add(node.value)
      store.getQuads(node, R.first, null, null).forEach(q => {
        if (q.object.termType === 'NamedNode') members.push(q.object.value)
      })
      node = store.getQuads(node, R.rest, null, null)[0]?.object
    }
    if (members.length) seen.forEach(id => unionNodes.add(id))
    return members
  }

  // domain/range 값을 읽는다. owl:unionOf 는 멤버로 풀어 uris 에 넣고,
  // 내보낼 때 다시 묶을 수 있도록 unions 에 그룹을 남긴다.
  const targets = (subj, pred) => {
    const uris = new Set()
    const unions = []
    store.getQuads(subj, pred, null, null).forEach(q => {
      if (q.object.termType === 'NamedNode') {
        uris.add(q.object.value)
      } else if (q.object.termType === 'BlankNode') {
        store.getQuads(q.object, R.unionOf, null, null).forEach(u => {
          const members = listMembers(u.object)
          if (!members.length) return
          members.forEach(m => uris.add(m))
          unions.push(members)
          unionNodes.add(q.object.value)
        })
      }
    })
    return { uris: [...uris], unions }
  }

  // ── Classes ──────────────────────────────────────────────
  // n3 는 blank node 값을 '_:' 없이 'n3-0' 형태로 주므로 termType 으로 걸러야 한다.
  const classUris = new Set()
  const addClass = term => { if (term.termType === 'NamedNode') classUris.add(term.value) }
  store.getQuads(null, R.type, R.Class, null).forEach(q => addClass(q.subject))
  store.getQuads(null, R.type, R.rdfsClass, null).forEach(q => addClass(q.subject))
  store.getQuads(null, R.subClassOf, null, null).forEach(q => {
    addClass(q.subject)
    addClass(q.object)
  })

  const classes = {}
  classUris.forEach(uri => {
    classes[uri] = {
      uri,
      labels:       labelVals(uri, R.label),
      comments:     labelVals(uri, R.comment),
      superClasses: store.getQuads(uri, R.subClassOf, null, null)
        .filter(q => q.object.termType === 'NamedNode')
        .map(q => q.object.value),
      subClasses:  [],
      outObjProps: [],
      inObjProps:  [],
      dataProps:   [],
    }
  })

  Object.values(classes).forEach(cls => {
    cls.superClasses.forEach(sup => {
      if (classes[sup]) classes[sup].subClasses.push(cls.uri)
    })
  })

  // ── Object Properties ─────────────────────────────────────
  const objectProperties = {}
  store.getQuads(null, R.type, R.ObjProp, null).forEach(q => {
    if (q.subject.termType !== 'NamedNode') return
    const uri = q.subject.value
    const chars = []
    if (hasType(uri, R.Functional))  chars.push('Functional')
    if (hasType(uri, R.InvFunc))     chars.push('InverseFunctional')
    if (hasType(uri, R.Transitive))  chars.push('Transitive')
    if (hasType(uri, R.Symmetric))   chars.push('Symmetric')
    if (hasType(uri, R.Asymmetric))  chars.push('Asymmetric')
    if (hasType(uri, R.Reflexive))   chars.push('Reflexive')
    if (hasType(uri, R.Irreflexive)) chars.push('Irreflexive')
    const { uris: domains, unions: domainUnions } = targets(uri, R.domain)
    const { uris: ranges, unions: rangeUnions } = targets(uri, R.range)
    objectProperties[uri] = {
      uri,
      labels:          labelVals(uri, R.label),
      comments:        labelVals(uri, R.comment),
      domains,
      ranges,
      domainUnions,
      rangeUnions,
      inverseOf:       vals(uri, R.inverseOf),
      characteristics: chars,
      superProps:      [],
    }
    domains.forEach(d => { if (classes[d]) classes[d].outObjProps.push(uri) })
    ranges.forEach(r  => { if (classes[r]) classes[r].inObjProps.push(uri) })
  })

  // ── Data Properties ───────────────────────────────────────
  const dataProperties = {}
  store.getQuads(null, R.type, R.DataProp, null).forEach(q => {
    if (q.subject.termType !== 'NamedNode') return
    const uri = q.subject.value
    const { uris: domains, unions: domainUnions } = targets(uri, R.domain)
    const { uris: ranges, unions: rangeUnions } = targets(uri, R.range)
    dataProperties[uri] = {
      uri,
      labels:   labelVals(uri, R.label),
      comments: labelVals(uri, R.comment),
      domains,
      ranges,
      domainUnions,
      rangeUnions,
      superProps: [],
    }
    domains.forEach(d => { if (classes[d]) classes[d].dataProps.push(uri) })
  })

  // rdfs:subPropertyOf: 같은 종류의 속성끼리만 계층으로 다룬다. (그 밖의 것은 원문 그대로 보존)
  for (const map of [objectProperties, dataProperties]) {
    Object.values(map).forEach(p => {
      p.superProps = store.getQuads(p.uri, R.subPropertyOf, null, null)
        .filter(q => q.object.termType === 'NamedNode' && map[q.object.value] && q.object.value !== p.uri)
        .map(q => q.object.value)
    })
  }

  // ── Annotation Properties ─────────────────────────────────
  const annotationProperties = {}
  store.getQuads(null, R.type, R.AnnProp, null).forEach(q => {
    if (q.subject.termType !== 'NamedNode') return
    const uri = q.subject.value
    const { uris: domains, unions: domainUnions } = targets(uri, R.domain)
    const { uris: ranges, unions: rangeUnions } = targets(uri, R.range)
    annotationProperties[uri] = {
      uri,
      labels:   labelVals(uri, R.label),
      comments: labelVals(uri, R.comment),
      domains,
      ranges,
      domainUnions,
      rangeUnions,
    }
  })

  // ── Instances (ABox) ──────────────────────────────────────
  // 파일 안의 Class 로 타입을 적었거나 owl:NamedIndividual 인 대상
  const schemaUris = new Set([
    ...classUris,
    ...Object.keys(objectProperties),
    ...Object.keys(dataProperties),
    ...Object.keys(annotationProperties),
  ])
  const instanceUris = new Set()
  store.getQuads(null, R.type, null, null).forEach(q => {
    if (q.subject.termType !== 'NamedNode' || schemaUris.has(q.subject.value)) return
    if (q.object.value === R.Individual || classUris.has(q.object.value)) instanceUris.add(q.subject.value)
  })

  const instances = {}
  const instancesOf = {}
  instanceUris.forEach(uri => {
    const inst = { uri, labels: [], comments: [], types: [], values: [], out: [], in: [] }
    const prefLabels = []
    store.getQuads(uri, null, null, null).forEach(({ predicate, object: o }) => {
      const pred = predicate.value
      const text = { value: o.value, lang: o.language || '' }
      // 데이터 타입(숫자, 날짜 등)은 편집해서 내보낼 때 그대로 쓰도록 남겨 둔다.
      if (o.termType === 'Literal' && !o.language && o.datatype && o.datatype.value !== XSD_STRING) text.dt = o.datatype.value
      if (pred === R.type) {
        if (o.termType === 'NamedNode' && o.value !== R.Individual) inst.types.push(o.value)
      } else if (pred === R.label) inst.labels.push({ ...text, p: pred })
      else if (pred === R.comment || pred === R.definition) inst.comments.push({ ...text, p: pred })
      else if (o.termType === 'Literal') {
        if (pred === R.prefLabel) prefLabels.push(text)
        inst.values.push({ p: pred, ...text })
      } else if (o.termType === 'NamedNode') {
        if (instanceUris.has(o.value)) inst.out.push({ p: pred, id: o.value })
        else inst.values.push({ p: pred, value: o.value, iri: true })
      }
    })
    if (!inst.labels.length) inst.labels = prefLabels.map(l => ({ ...l, derived: true }))
    instances[uri] = inst
  })
  // 이름이 같은 인스턴스는 구분할 수 있게 URI 의 바로 윗 경로를 덧붙여 보여준다.
  const nameCount = new Map()
  instanceUris.forEach(uri => nameCount.set(localName(uri), (nameCount.get(localName(uri)) ?? 0) + 1))
  Object.values(instances).forEach(inst => {
    if (nameCount.get(localName(inst.uri)) > 1) inst.hint = inst.uri.split(/[#\/]/).at(-2) ?? ''
  })

  Object.values(instances).forEach(inst => {
    inst.types.forEach(t => { (instancesOf[t] ??= []).push(inst.uri) })
    inst.out.forEach(({ p, id }) => instances[id].in.push({ p, id: inst.uri }))
  })

  // ── 내보낼 때 그대로 보존할 트리플 ─────────────────────────
  // 위에서 읽어 serializer 가 다시 쓰는 것만 빼고 모두 남긴다. (인스턴스, 그 밖의 주석 등)
  const regenerated = ({ subject, predicate, object }) => {
    if (subject.termType === 'BlankNode') return unionNodes.has(subject.value)
    const s = subject.value, pred = predicate.value, o = object.value
    const named = object.termType === 'NamedNode'
    const text = pred === R.label || pred === R.comment
    const target = (pred === R.domain || pred === R.range) && (named || unionNodes.has(o))
    if (classes[s] && (text || (pred === R.subClassOf && named) || (pred === R.type && o === R.Class))) return true
    if (pred === R.subPropertyOf && named &&
        ((objectProperties[s] && objectProperties[o]) || (dataProperties[s] && dataProperties[o])) && s !== o) return true
    if (objectProperties[s] && (text || target || (pred === R.inverseOf && named) ||
        (pred === R.type && (o === R.ObjProp || CHARACTERISTIC_TYPES.has(o))))) return true
    if (dataProperties[s] && (text || target || (pred === R.type && o === R.DataProp))) return true
    if (annotationProperties[s] && (text || target || (pred === R.type && o === R.AnnProp))) return true
    return false
  }
  const extra = quads.filter(q => !regenerated(q))

  // 파일에 처음 나온 순서(주어 기준). 목록을 '파일 순서'로 정렬할 때 쓴다.
  const order = {}
  let seq = 0
  quads.forEach(q => { if (q.subject.termType === 'NamedNode' && !(q.subject.value in order)) order[q.subject.value] = seq++ })

  // ── 온톨로지 자체의 정보(owl:Ontology 에 붙은 제목·설명·버전·imports 등) ──
  // 보여주기만 하고, 내보낼 때는 extra 에 남은 원문 그대로 쓴다.
  const ontologyInfo = store.getQuads(null, R.type, R.Ontology, null).map(t => ({
    uri: t.subject.termType === 'NamedNode' ? t.subject.value : '',
    annotations: store.getQuads(t.subject, null, null, null)
      .filter(q => !(q.predicate.value === R.type && q.object.value === R.Ontology) && q.object.termType !== 'BlankNode')
      .map(q => ({
        p: q.predicate.value,
        value: q.object.value,
        lang: q.object.language || '',
        iri: q.object.termType === 'NamedNode',
      })),
  }))

  console.log('[OntologyViewer] parsed:', {
    prefixes: Object.keys(prefixes).length,
    classes: Object.keys(classes).length,
    objectProperties: Object.keys(objectProperties).length,
    dataProperties: Object.keys(dataProperties).length,
    instances: Object.keys(instances).length,
  })

  return {
    prefixes, classes, objectProperties, dataProperties, annotationProperties,
    instances, instancesOf, extra, schemaUris: [...schemaUris], ontologyInfo, order,
    origin: {}, // 같은 파일에서 나온 상태인지 가려내는 표식 (편집해도 그대로 이어진다)
  }
}

export function localName(uri) {
  const parts = uri.split(/[#\/]/)
  return parts[parts.length - 1] || uri
}

export function shorten(uri, prefixes) {
  if (prefixes) {
    for (const [p, ns] of Object.entries(prefixes)) {
      if (uri.startsWith(ns)) return `${p}:${uri.slice(ns.length)}`
    }
  }
  return localName(uri)
}

// 'en' 은 라벨 대신 클래스/프로퍼티 이름(URI local name)을 보여준다.
// 그 외 언어는 해당 언어 라벨 → 무태그 라벨 → 이름 순으로 폴백하며,
// 다른 언어의 라벨을 대신 노출하지 않는다.
export function getDisplayName(item, lang = '') {
  const { labels } = item
  if (lang === 'en') return localName(item.uri)
  if (!labels.length) return localName(item.uri)
  if (lang) {
    const match = labels.find(l => l.lang === lang)
    if (match) return match.value
    const noLang = labels.find(l => !l.lang)
    return noLang ? noLang.value : localName(item.uri)
  }
  const noLang = labels.find(l => !l.lang)
  return noLang ? noLang.value : labels[0].value
}

export function getAvailableLangs(ontology) {
  const langs = new Set()
  const allItems = [
    ...Object.values(ontology.classes),
    ...Object.values(ontology.objectProperties),
    ...Object.values(ontology.dataProperties),
    ...Object.values(ontology.annotationProperties),
    ...Object.values(ontology.instances),
  ]
  allItems.forEach(item =>
    item.labels.forEach(l => { if (l.lang) langs.add(l.lang) })
  )
  return langs
}

export function getComments(item, lang = '') {
  const { comments } = item
  if (!comments.length) return []
  if (lang) {
    const matches = comments.filter(c => c.lang === lang)
    if (matches.length) return matches.map(c => c.value)
  }
  const noLang = comments.filter(c => !c.lang)
  if (noLang.length) return noLang.map(c => c.value)
  return comments.map(c => c.value)
}

export function getNsPrefix(uri, prefixes) {
  if (prefixes) {
    for (const [p, ns] of Object.entries(prefixes)) {
      if (uri.startsWith(ns)) return p || ns
    }
  }
  const m = uri.match(/^(.+[#\/])[^#\/]+$/)
  return m ? m[1] : '(default)'
}
