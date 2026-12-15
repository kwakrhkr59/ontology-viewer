import { useMemo, useState } from 'react'
import { RenameInput, ConfirmPop } from './RowEdit'
import { STD_PREFIXES } from '../utils/ttlSerializer'
import { customPrefixes, prefixUsage, validatePrefix } from '../utils/prefixes'

const label = p => (p === '' ? ':' : `${p}:`)

// 온톨로지 정보 패널의 Prefixes 구역. 보기와, 편집 모드에서 추가·이름 변경·삭제.
// onUpdate(prefixes) 가 있으면 편집할 수 있다.
export default function PrefixSection({ ontology, onUpdate, showToast }) {
  const [renaming, setRenaming]   = useState(null)   // 이름을 고치는 prefix
  const [deleting, setDeleting]   = useState(null)   // 삭제 확인 중인 prefix
  const [name, setName]           = useState('')
  const [ns, setNs]               = useState('')
  const [error, setError]         = useState('')
  const usage = useMemo(() => prefixUsage(ontology), [ontology])
  const custom = customPrefixes(ontology.prefixes)
  const std = Object.entries(STD_PREFIXES)

  const commit = prefixes => onUpdate(prefixes)

  const rename = (from, to) => {
    const err = validatePrefix(ontology.prefixes, to, undefined, from)
    if (err) return showToast(err)
    const next = Object.fromEntries(Object.entries(ontology.prefixes).map(([p, v]) => [p === from ? to : p, v]))
    commit(next)
  }
  const remove = p => {
    const { [p]: _, ...rest } = ontology.prefixes
    commit(rest)
    setDeleting(null)
  }
  const add = e => {
    e.preventDefault()
    const n = name.trim(), v = ns.trim()
    const err = validatePrefix(ontology.prefixes, n, v)
    if (err) return setError(err)
    commit({ ...ontology.prefixes, [n]: v })
    setName(''); setNs(''); setError('')
  }

  const row = ([p, v], locked) => (
    <div key={p} className="pfx-item">
      <div className={`pfx-row${locked ? ' is-std' : ''}`}>
        <div className="pfx-head">
          {renaming === p
            ? <RenameInput initial={p} onSave={to => rename(p, to)} onClose={() => setRenaming(null)} />
            : <span className="pfx-name" title={locked ? '표준 prefix (항상 포함, 수정 불가)' : p === '' ? '기본 prefix (이름 없음)' : p}>{label(p)}</span>}
          <span className="pfx-meta">
            <span className="pfx-count" title="이 namespace로 시작하는 항목 수">{(usage[p] ?? 0).toLocaleString()}개</span>
            {onUpdate && !locked && renaming !== p && (
              <span className="pfx-acts">
                <button type="button" className="tree-action" title="이름 수정" aria-label="이름 수정" onClick={() => setRenaming(p)}>✎</button>
                <button type="button" className="tree-action tree-action--danger" title="삭제" aria-label="삭제" onClick={() => setDeleting(p)}>✕</button>
              </span>
            )}
          </span>
        </div>
        <div className="pfx-ns detail-datatype" title={v}>{v}</div>
      </div>
      {deleting === p && (
        <ConfirmPop name={label(p)} choices={[{ label: '삭제', opts: {} }]}
                    note={usage[p] > 0 ? `이 namespace의 항목 ${usage[p].toLocaleString()}개는 전체 주소(<…>)로 저장됩니다.` : ''}
                    onConfirm={() => remove(p)} onCancel={() => setDeleting(null)} />
      )}
    </div>
  )

  return (
    <div className="pfx">
      {custom.length === 0 && <p className="detail-none">이 파일에는 prefix가 정의되어 있지 않습니다.</p>}
      {custom.map(e => row(e, false))}
      {std.map(e => row(e, true))}
      {onUpdate && (
        <form className="pfx-add" onSubmit={add}>
          <input value={name} onChange={e => { setName(e.target.value); setError('') }} placeholder="prefix" title="비워 두면 기본 prefix( : )가 됩니다"
                 aria-label="새 prefix 이름" className="pfx-input pfx-input--name" />
          <input value={ns} onChange={e => { setNs(e.target.value); setError('') }} placeholder="http://example.org/ns#"
                 aria-label="새 namespace 주소" className="pfx-input" />
          <button type="submit" className="pfx-add-btn">추가</button>
          {error && <p className="pfx-error">{error}</p>}
        </form>
      )}
    </div>
  )
}
