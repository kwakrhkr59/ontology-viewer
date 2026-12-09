import { useEffect, useMemo, useState } from 'react'
import { getDisplayName, getAvailableLangs, localName, shorten } from '../utils/ttlParser'
import { editModel } from '../utils/instanceEdit'

const XSD = 'http://www.w3.org/2001/XMLSchema#'
const INTEGERS = ['integer', 'int', 'long', 'short', 'nonNegativeInteger', 'positiveInteger']
const DECIMALS = ['decimal', 'float', 'double']

// 입력칸 종류: 데이터 타입에 맞춰 숫자 / 참거짓 / 날짜 / 글자로 나눈다.
function kindOf(dt) {
  const name = dt?.startsWith(XSD) ? dt.slice(XSD.length) : ''
  if (INTEGERS.includes(name)) return 'integer'
  if (DECIMALS.includes(name)) return 'decimal'
  if (name === 'boolean') return 'boolean'
  if (name === 'date') return 'date'
  return 'text'
}

export function Section({ title, count, children }) {
  return (
    <section className="detail-section">
      <h3 className="detail-section-title">
        {title}
        {count != null && <span className="detail-count">{count}</span>}
      </h3>
      {children}
    </section>
  )
}

// 쓰는 동안은 칸 안에서만 바꾸고, 칸을 벗어나거나 Enter 를 누르면 한 번에 반영한다.
function Draft({ value, onCommit, multiline, className = '', ...rest }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const commit = () => { if (text !== value) onCommit(text) }
  const props = {
    ...rest,
    className: `ie-input ${className}`,
    value: text,
    onChange: e => setText(e.target.value),
    onBlur: commit,
    onKeyDown: e => {
      if (e.key === 'Enter' && !multiline) e.currentTarget.blur()
      if (e.key === 'Escape') { setText(value); e.currentTarget.blur() }
    },
  }
  return multiline ? <textarea rows={2} {...props} /> : <input {...props} />
}

function ValueInput({ dt, value, onCommit }) {
  const kind = kindOf(dt)
  if (kind === 'boolean') {
    return (
      <select className="ie-input" value={value} onChange={e => onCommit(e.target.value)}>
        {!['true', 'false'].includes(value) && <option value={value}>{value || '—'}</option>}
        <option value="true">true</option>
        <option value="false">false</option>
      </select>
    )
  }
  if (kind === 'integer' || kind === 'decimal') {
    return <Draft type="number" step={kind === 'integer' ? 1 : 'any'} value={value} onCommit={onCommit} />
  }
  if (kind === 'date') return <Draft type="date" value={value} onCommit={onCommit} />
  return <Draft multiline={value.length > 40} value={value} onCommit={onCommit} />
}

const LANG_NAMES = { ko: '한국어', en: '영어', ja: '일본어', zh: '중국어' }

// 언어는 직접 치지 않고 고른다. "언어 없음"은 어느 언어로 보든 쓰이는 값이다.
export function LangSelect({ value, langs, onChange }) {
  const codes = [...new Set(['ko', 'en', ...langs, ...(value ? [value] : [])])]
  return (
    <select className="ie-input ie-lang" value={value ?? ''} onChange={e => onChange(e.target.value)} title="이 글이 어느 언어인지">
      <option value="">언어 없음</option>
      {codes.map(c => <option key={c} value={c}>{LANG_NAMES[c] ? `${LANG_NAMES[c]} (${c})` : c}</option>)}
    </select>
  )
}

function RemoveButton({ onClick, label }) {
  return <button className="ie-remove" onClick={onClick} title={label} aria-label={label}>✕</button>
}

// 새로 추가하는 한 줄. 글을 쓰고 나면 그때 목록에 들어간다. (빈 줄이 파일에 남지 않게)
function NewRow({ multiline, placeholder, langs, onAdd, onCancel }) {
  const [lang, setLang] = useState('')
  return (
    <div className="ie-row">
      <LangSelect value={lang} langs={langs} onChange={setLang} />
      <Draft multiline={multiline} value="" placeholder={placeholder} autoFocus
             onCommit={value => { if (value.trim()) onAdd({ value, lang }) }} />
      <RemoveButton label="취소" onClick={onCancel} />
    </div>
  )
}

// 이름 / 설명처럼 (언어, 글) 쌍의 목록
export function TextList({ title, items, langs, onChange, multiline, addLabel, placeholder }) {
  const [adding, setAdding] = useState(false)
  const set = (i, patch) => onChange(items.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  const remove = i => onChange(items.filter((_, j) => j !== i))
  return (
    <Section title={title} count={items.length || null}>
      <div className="ie-rows">
        {items.map((t, i) => (
          <div className="ie-row" key={i}>
            <LangSelect value={t.lang} langs={langs} onChange={lang => set(i, { lang })} />
            <Draft multiline={multiline} value={t.value} placeholder={placeholder}
                   onCommit={value => (value.trim() ? set(i, { value }) : remove(i))} />
            <RemoveButton label={`${title} 지우기`} onClick={() => remove(i)} />
          </div>
        ))}
        {adding && (
          <NewRow multiline={multiline} placeholder={placeholder} langs={langs} onCancel={() => setAdding(false)}
                  onAdd={t => { setAdding(false); onChange([...items, t]) }} />
        )}
      </div>
      {!adding && <button className="ie-add" onClick={() => setAdding(true)}>+ {addLabel}</button>}
    </Section>
  )
}

// 인스턴스의 이름과 설명 편집
export function InstanceTextEditor({ ontology, uri, onChange }) {
  const model = editModel(ontology.instances[uri])
  const update = patch => onChange(uri, { ...model, ...patch })
  const langs = useMemo(() => [...getAvailableLangs(ontology)], [ontology.classes, ontology.instances])
  return (
    <>
      <TextList title="Name" items={model.labels} langs={langs} onChange={labels => update({ labels })}
                addLabel="이름 추가" placeholder="이름" />
      <TextList title="Description" items={model.comments} langs={langs} multiline onChange={comments => update({ comments })}
                addLabel="설명 추가" placeholder="설명" />
    </>
  )
}

// 데이터 값과 나가는 관계 편집
export function InstanceDataEditor({ ontology, uri, lang, onChange, onSelectInstance }) {
  const inst  = ontology.instances[uri]
  const model = editModel(inst)
  const update = patch => onChange(uri, { ...model, ...patch })

  // 이 인스턴스의 Class 에 맞는 속성을 먼저 보여주고, 나머지도 모두 고를 수 있게 한다.
  const group = map => {
    const all = Object.values(map).sort((a, b) => getDisplayName(a, lang).localeCompare(getDisplayName(b, lang)))
    const fits = p => p.domains.some(d => inst.types.includes(d))
    return { fit: all.filter(fits), other: all.filter(p => !fits(p)) }
  }
  const dataProps = useMemo(() => group(ontology.dataProperties), [ontology.dataProperties, inst.types, lang]) // eslint-disable-line react-hooks/exhaustive-deps
  const objProps  = useMemo(() => group(ontology.objectProperties), [ontology.objectProperties, inst.types, lang]) // eslint-disable-line react-hooks/exhaustive-deps

  const dtOf = (v) => v.dt ?? ontology.dataProperties[v.p]?.ranges?.[0]

  return (
    <>
      <Section title="Data Values" count={model.values.length || null}>
        <div className="ie-rows">
          {model.values.map((v, i) => {
            const prop = ontology.dataProperties[v.p]
            return (
              <div className="ie-row ie-row--value" key={i}>
                <span className="ie-name" title={v.p}>{prop ? getDisplayName(prop, lang) : shorten(v.p, ontology.prefixes)}</span>
                <ValueInput dt={dtOf(v)} value={v.value}
                            onCommit={value => update({ values: model.values.map((x, j) => (j === i ? { ...x, value } : x)) })} />
                <RemoveButton label="값 지우기" onClick={() => update({ values: model.values.filter((_, j) => j !== i) })} />
              </div>
            )
          })}
        </div>
        <AddValue props={dataProps} lang={lang}
                  onAdd={(p, value) => {
                    const range = ontology.dataProperties[p]?.ranges?.[0]
                    const dt = range && kindOf(range) !== 'text' ? range : undefined
                    update({ values: [...model.values, { p, value, lang: '', ...(dt ? { dt } : {}) }] })
                  }}
                  dtOf={p => ontology.dataProperties[p]?.ranges?.[0]} />
      </Section>

      <Section title="Relations (Outbound)" count={model.out.length || null}>
        <div className="ie-rows">
          {model.out.map((r, i) => {
            const prop = ontology.objectProperties[r.p]
            const target = ontology.instances[r.id]
            return (
              <div className="ie-row ie-row--rel" key={`${r.p} ${r.id}`}>
                <span className="ie-name ie-name--obj" title={r.p}>{prop ? getDisplayName(prop, lang) : localName(r.p)}</span>
                <span className="rel-arrow" aria-hidden="true">→</span>
                <button className="detail-instance ie-target" onClick={() => onSelectInstance(r.id)} title={r.id}>
                  {target ? getDisplayName(target, lang) : localName(r.id)}
                </button>
                <RemoveButton label="관계 지우기" onClick={() => update({ out: model.out.filter((_, j) => j !== i) })} />
              </div>
            )
          })}
        </div>
        <AddRelation props={objProps} ontology={ontology} lang={lang} self={uri}
                     onAdd={(p, id) => {
                       if (model.out.some(r => r.p === p && r.id === id)) return false
                       update({ out: [...model.out, { p, id }] })
                       return true
                     }} />
      </Section>
    </>
  )
}

// 속성 선택: 이 Class 의 속성이 먼저, 그 밖의 속성은 아래 묶음에
function PropSelect({ props, lang, value, onChange }) {
  const opt = x => <option key={x.uri} value={x.uri}>{getDisplayName(x, lang)}</option>
  return (
    <select className="ie-input" value={value} onChange={e => onChange(e.target.value)}>
      {props.fit.length > 0 && <optgroup label="이 Class의 속성">{props.fit.map(opt)}</optgroup>}
      {props.other.length > 0 && <optgroup label={props.fit.length ? '그 밖의 속성' : '속성'}>{props.other.map(opt)}</optgroup>}
    </select>
  )
}

const firstProp = props => (props.fit[0] ?? props.other[0])?.uri ?? ''

function AddValue({ props, lang, onAdd, dtOf }) {
  const [open, setOpen] = useState(false)
  const [p, setP] = useState('')
  const [value, setValue] = useState('')
  if (!open) return <button className="ie-add" onClick={() => { setOpen(true); setP(firstProp(props)); setValue('') }}>+ 값 추가</button>
  const kind = kindOf(dtOf(p))
  const done = () => { if (p && value !== '') { onAdd(p, value); setOpen(false) } }
  return (
    <div className="ie-form">
      <PropSelect props={props} lang={lang} value={p} onChange={v => { setP(v); setValue('') }} />
      {kind === 'boolean' ? (
        <select className="ie-input" value={value} onChange={e => setValue(e.target.value)}>
          <option value="">선택</option><option value="true">true</option><option value="false">false</option>
        </select>
      ) : (
        <input className="ie-input" autoFocus
               type={kind === 'integer' || kind === 'decimal' ? 'number' : kind === 'date' ? 'date' : 'text'}
               step={kind === 'integer' ? 1 : kind === 'decimal' ? 'any' : undefined}
               placeholder="값" value={value} onChange={e => setValue(e.target.value)}
               onKeyDown={e => { if (e.key === 'Enter') done(); if (e.key === 'Escape') setOpen(false) }} />
      )}
      <div className="ie-form-actions">
        <button className="ie-btn" onClick={() => setOpen(false)}>취소</button>
        <button className="ie-btn ie-btn--ok" disabled={!p || value === ''} onClick={done}>추가</button>
      </div>
    </div>
  )
}

function AddRelation({ props, ontology, lang, self, onAdd }) {
  const [open, setOpen] = useState(false)
  const [p, setP] = useState('')
  const [query, setQuery] = useState('')

  // 인스턴스가 많아도 입력한 만큼만 찾아 20개까지 보여준다.
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!open || !q) return []
    const found = []
    for (const inst of Object.values(ontology.instances)) {
      if (inst.uri === self) continue
      if (inst.uri.toLowerCase().includes(q) || getDisplayName(inst, lang).toLowerCase().includes(q) ||
          inst.labels.some(l => l.value.toLowerCase().includes(q))) {
        found.push(inst)
        if (found.length >= 20) break
      }
    }
    return found
  }, [query, open, ontology.instances, lang, self])

  if (!props.fit.length && !props.other.length) return null
  if (!open) return <button className="ie-add" onClick={() => { setOpen(true); setP(firstProp(props)); setQuery('') }}>+ 관계 추가</button>

  const pick = inst => { if (onAdd(p, inst.uri) !== false) setOpen(false) }
  return (
    <div className="ie-form">
      <PropSelect props={props} lang={lang} value={p} onChange={setP} />
      <input className="ie-input" autoFocus placeholder="연결할 인스턴스 이름 검색" value={query}
             onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }} />
      {query.trim() && (
        <div className="ie-results">
          {results.map(inst => (
            <button key={inst.uri} className="ie-result" onClick={() => pick(inst)} title={inst.uri}>
              {getDisplayName(inst, lang)}
              {inst.hint && <small className="detail-hint">{inst.hint}</small>}
            </button>
          ))}
          {!results.length && <div className="ie-empty">찾는 인스턴스가 없습니다</div>}
        </div>
      )}
      <div className="ie-form-actions">
        <button className="ie-btn" onClick={() => setOpen(false)}>닫기</button>
      </div>
    </div>
  )
}

// 소속 Class 편집. 하나는 남겨야 해서 마지막 하나는 지울 수 없다. (Class 가 없으면 파일을 다시 열 때 인스턴스로 읽히지 않는다)
export function InstanceClassEditor({ ontology, uri, lang, onChange }) {
  const inst  = ontology.instances[uri]
  const types = inst.types.filter(t => ontology.classes[t])
  const options = Object.values(ontology.classes)
    .filter(c => !inst.types.includes(c.uri))
    .sort((a, b) => getDisplayName(a, lang).localeCompare(getDisplayName(b, lang)))
  return (
    <Section title="Class" count={types.length || null}>
      <div className="ie-chips">
        {types.map(t => (
          <span className="ie-chip" key={t} title={t}>
            {getDisplayName(ontology.classes[t], lang)}
            {inst.types.length > 1 && (
              <button className="ie-chip-x" onClick={() => onChange(uri, inst.types.filter(x => x !== t))}
                      title="이 Class에서 빼기" aria-label="이 Class에서 빼기">✕</button>
            )}
          </span>
        ))}
      </div>
      {options.length > 0 && (
        <select className="ie-input ie-class-add" value="" onChange={e => e.target.value && onChange(uri, [...inst.types, e.target.value])}>
          <option value="">+ Class 추가</option>
          {options.map(c => <option key={c.uri} value={c.uri}>{getDisplayName(c, lang)}</option>)}
        </select>
      )}
    </Section>
  )
}
