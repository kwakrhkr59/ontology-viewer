import { Writer } from 'n3'

const STD = {
  rdf:  'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  owl:  'http://www.w3.org/2002/07/owl#',
  xsd:  'http://www.w3.org/2001/XMLSchema#',
}

export const STD_PREFIXES = STD

const CHAR_TYPES = {
  Functional:        'owl:FunctionalProperty',
  InverseFunctional: 'owl:InverseFunctionalProperty',
  Transitive:        'owl:TransitiveProperty',
  Symmetric:         'owl:SymmetricProperty',
  Asymmetric:        'owl:AsymmetricProperty',
  Reflexive:         'owl:ReflexiveProperty',
  Irreflexive:       'owl:IrreflexiveProperty',
}

// 가장 긴 네임스페이스로 줄인다. 남는 이름에 '/' 같은 문자가 있으면 줄이지 않는다.
const SAFE_LOCAL = /^([\wÀ-￿]([\wÀ-￿.-]*[\wÀ-￿-])?)?$/

function shorten(uri, allPfx) {
  let best = null
  for (const [p, ns] of Object.entries(allPfx)) {
    if (uri.startsWith(ns) && (!best || ns.length > best[1].length)) best = [p, ns]
  }
  if (best) {
    const local = uri.slice(best[1].length)
    if (SAFE_LOCAL.test(local)) return `${best[0]}:${local}`
  }
  return `<${uri}>`
}

function lit(value, lang) {
  const e = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '')
  return lang ? `"${e}"@${lang}` : `"${e}"`
}

function block(out, subj, pairs) {
  if (!pairs.length) return
  out.push(subj)
  pairs.forEach(([pred, obj], i) => {
    out.push(`    ${pred} ${obj}${i < pairs.length - 1 ? ' ;' : ' .'}`)
  })
  out.push('')
}

// 같은 술어를 반복하면 교집합이 되므로, union 이었던 멤버는 owl:unionOf 로 다시 묶는다.
// 편집으로 빠진 멤버는 제외하고, 어느 union 에도 없는 값은 개별 트리플로 쓴다.
function targetPairs(pred, uris, unions = [], s, type = 'owl:Class') {
  const pairs = []
  unions.forEach(group => {
    const members = group.filter(u => uris.includes(u))
    if (members.length === 1) pairs.push([pred, s(members[0])])
    if (members.length > 1) {
      pairs.push([pred, `[ a ${type} ; owl:unionOf ( ${members.map(s).join(' ')} ) ]`])
    }
  })
  uris
    .filter(u => !unions.some(group => group.includes(u)))
    .forEach(u => pairs.push([pred, s(u)]))
  return pairs
}

const RDF_TYPE = `${STD.rdf}type`

// 편집 대상이 아닌 트리플(인스턴스 등)은 원문 그대로 쓴다. 삭제한 스키마 항목에 대한 것은 뺀다.
function preserved(extra, removed, prefixes) {
  const quads = extra.filter(q =>
    !removed.has(q.subject.value) && !(q.predicate.value === RDF_TYPE && removed.has(q.object.value)))
  if (!quads.length) return ''
  const writer = new Writer({ prefixes })
  writer.addQuads(quads)
  let text = ''
  writer.end((error, result) => {
    if (error) throw error
    text = result
  })
  return text
}

export function serializeToTTL(ontology) {
  const { prefixes, classes, objectProperties, dataProperties, annotationProperties, extra = [], schemaUris = [] } = ontology
  const allPfx = { ...STD, ...prefixes }
  const s = (uri) => shorten(uri, allPfx)
  const out = []

  // Standard prefix declarations
  for (const [p, ns] of Object.entries(STD)) {
    out.push(`@prefix ${p}: <${ns}> .`)
  }
  // Custom prefix declarations
  for (const [p, ns] of Object.entries(prefixes)) {
    if (!STD[p]) out.push(`@prefix ${p || ''}: <${ns}> .`)
  }
  out.push('')

  // Classes
  for (const cls of Object.values(classes)) {
    const pairs = [['a', 'owl:Class']]
    cls.labels.forEach(l => pairs.push(['rdfs:label', lit(l.value, l.lang)]))
    cls.comments.forEach(c => pairs.push(['rdfs:comment', lit(c.value, c.lang)]))
    cls.superClasses.forEach(sup => pairs.push(['rdfs:subClassOf', s(sup)]))
    block(out, s(cls.uri), pairs)
  }

  // Object Properties
  for (const prop of Object.values(objectProperties)) {
    const types = ['owl:ObjectProperty', ...prop.characteristics.map(c => CHAR_TYPES[c]).filter(Boolean)]
    const pairs = types.map(t => ['a', t])
    prop.labels.forEach(l => pairs.push(['rdfs:label', lit(l.value, l.lang)]))
    prop.comments.forEach(c => pairs.push(['rdfs:comment', lit(c.value, c.lang)]))
    pairs.push(...targetPairs('rdfs:domain', prop.domains, prop.domainUnions, s))
    pairs.push(...targetPairs('rdfs:range', prop.ranges, prop.rangeUnions, s))
    prop.inverseOf.forEach(inv => pairs.push(['owl:inverseOf', s(inv)]))
    ;(prop.superProps ?? []).filter(u => objectProperties[u]).forEach(sup => pairs.push(['rdfs:subPropertyOf', s(sup)]))
    block(out, s(prop.uri), pairs)
  }

  // Data Properties
  for (const prop of Object.values(dataProperties)) {
    const pairs = [['a', 'owl:DatatypeProperty']]
    prop.labels.forEach(l => pairs.push(['rdfs:label', lit(l.value, l.lang)]))
    prop.comments.forEach(c => pairs.push(['rdfs:comment', lit(c.value, c.lang)]))
    pairs.push(...targetPairs('rdfs:domain', prop.domains, prop.domainUnions, s))
    pairs.push(...targetPairs('rdfs:range', prop.ranges, prop.rangeUnions, s, 'rdfs:Datatype'))
    ;(prop.superProps ?? []).filter(u => dataProperties[u]).forEach(sup => pairs.push(['rdfs:subPropertyOf', s(sup)]))
    block(out, s(prop.uri), pairs)
  }

  // Annotation Properties
  for (const prop of Object.values(annotationProperties)) {
    const pairs = [['a', 'owl:AnnotationProperty']]
    prop.labels.forEach(l => pairs.push(['rdfs:label', lit(l.value, l.lang)]))
    prop.comments.forEach(c => pairs.push(['rdfs:comment', lit(c.value, c.lang)]))
    pairs.push(...targetPairs('rdfs:domain', prop.domains, prop.domainUnions, s))
    pairs.push(...targetPairs('rdfs:range', prop.ranges, prop.rangeUnions, s))
    block(out, s(prop.uri), pairs)
  }

  const removed = new Set(schemaUris.filter(u =>
    !classes[u] && !objectProperties[u] && !dataProperties[u] && !annotationProperties[u]))
  return out.join('\n') + '\n' + preserved(extra, removed, allPfx)
}
