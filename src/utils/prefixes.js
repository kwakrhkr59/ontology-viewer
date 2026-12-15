import { STD_PREFIXES } from './ttlSerializer'

export const isStdPrefix = p => p in STD_PREFIXES

// 표준(rdf·rdfs·owl·xsd)을 뺀, 사용자가 고칠 수 있는 prefix 들
export const customPrefixes = prefixes => Object.entries(prefixes).filter(([p]) => !isStdPrefix(p))

// 새 항목을 만들 때 기본으로 쓰는 prefix. 정해 둔 것이 없으면 첫 번째 것.
export function defaultPrefixOf(ontology) {
  const custom = customPrefixes(ontology.prefixes)
  return custom.some(([p]) => p === ontology.defaultPrefix) ? ontology.defaultPrefix : (custom[0]?.[0] ?? '')
}

// prefix 마다 그 namespace 로 시작하는 항목(Class·속성·인스턴스)이 몇 개인지. 가장 긴 namespace 쪽으로 센다.
export function prefixUsage(ontology) {
  const all = Object.entries({ ...STD_PREFIXES, ...ontology.prefixes })
  const counts = Object.fromEntries(all.map(([p]) => [p, 0]))
  const uris = [
    ...Object.keys(ontology.classes), ...Object.keys(ontology.objectProperties),
    ...Object.keys(ontology.dataProperties), ...Object.keys(ontology.annotationProperties ?? {}),
    ...Object.keys(ontology.instances),
  ]
  uris.forEach(u => {
    let best = null
    for (const [p, ns] of all) if (ns && u.startsWith(ns) && (!best || ns.length > best[1].length)) best = [p, ns]
    if (best) counts[best[0]]++
  })
  return counts
}

const NAME_RE = /^[A-Za-z_][\w.-]*$/
const BAD_NS = /[\s<>"{}|^`\\]/

// 이름(name)과 namespace(ns)가 쓸 수 있는지 본다. 문제가 있으면 안내 문구를, 괜찮으면 ''를 돌려준다.
// except: 이름을 바꾸는 중이면 그 prefix 자신은 중복으로 보지 않는다.
export function validatePrefix(prefixes, name, ns, except = null) {
  if (name !== '' && !NAME_RE.test(name)) return 'prefix는 영문자로 시작하고 영문자·숫자·_·-·. 만 쓸 수 있습니다'
  if (isStdPrefix(name)) return `${name}은(는) 표준 prefix라 쓸 수 없습니다`
  if (name !== except && name in prefixes) return `${name || '기본'} prefix가 이미 있습니다`
  if (ns !== undefined) {
    if (!ns.trim()) return 'namespace 주소를 입력하세요'
    if (BAD_NS.test(ns)) return 'namespace에 공백이나 < > " 같은 문자는 쓸 수 없습니다'
  }
  return ''
}
