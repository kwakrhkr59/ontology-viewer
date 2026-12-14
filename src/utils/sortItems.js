import { getDisplayName } from './ttlParser'

// 목록 정렬 기준. 고른 값은 브라우저에 기억한다.
export const SORT_MODES = [
  { id: 'name',  label: '이름순' },
  { id: 'file',  label: '파일 순서' },
  { id: 'count', label: '인스턴스 수', classOnly: true },
]

const KEY = 'ontology-viewer:sort'
const DIR_KEY = 'ontology-viewer:sort-dir'

export function loadSortMode() {
  try {
    const v = localStorage.getItem(KEY)
    return SORT_MODES.some(m => m.id === v) ? v : 'name'
  } catch { return 'name' }
}

export function loadSortDir() {
  try { return localStorage.getItem(DIR_KEY) === 'desc' ? 'desc' : 'asc' } catch { return 'asc' }
}

export function saveSortDir(dir) {
  try { localStorage.setItem(DIR_KEY, dir) } catch { /* 저장소를 못 써도 동작에는 지장 없음 */ }
}

export function saveSortMode(mode) {
  try { localStorage.setItem(KEY, mode) } catch { /* 저장소를 못 써도 동작에는 지장 없음 */ }
}

// 비교 함수를 만든다. 같으면 이름순으로 가른다.
//   file : 파일에 처음 나온 순서 (편집 중 새로 만든 항목은 맨 뒤)
//   count: 소속 인스턴스 수 (Class 목록에서만, 그 밖에는 이름순)
// 오름차순은 A→Z · 파일 앞쪽부터 · 적은 쪽부터, 내림차순은 그 반대.
export function makeComparator(mode, ontology, lang, { isClass = false, dir = 'asc' } = {}) {
  const byName = (a, b) => getDisplayName(a, lang).localeCompare(getDisplayName(b, lang))
  let base = byName
  if (mode === 'file') {
    const order = ontology?.order ?? {}
    const at = x => order[x.uri] ?? Infinity
    base = (a, b) => {
      const d = at(a) - at(b)
      return d === 0 || Number.isNaN(d) ? byName(a, b) : d
    }
  } else if (mode === 'count' && isClass) {
    const n = x => ontology?.instancesOf?.[x.uri]?.length ?? 0
    base = (a, b) => n(a) - n(b) || byName(a, b)
  }
  return dir === 'desc' ? (a, b) => base(b, a) : base
}
