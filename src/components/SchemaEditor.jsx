import { useMemo } from 'react'
import { getDisplayName, getAvailableLangs, shorten } from '../utils/ttlParser'
import { TextList, Section } from './InstanceEditor'
import { XSD_TYPES, CHARACTERISTICS } from './EditModal'

// 이름·설명 편집. Class 와 속성이 같이 쓴다.
function TextFields({ item, ontology, patch }) {
  const langs = useMemo(() => [...getAvailableLangs(ontology)], [ontology.classes, ontology.instances]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <TextList title="Name" items={item.labels} langs={langs} onChange={labels => patch({ labels })}
                addLabel="이름 추가" placeholder="이름" />
      <TextList title="Description" items={item.comments} langs={langs} multiline onChange={comments => patch({ comments })}
                addLabel="설명 추가" placeholder="설명" />
    </>
  )
}

// 칩으로 보여주는 선택 목록. 고른 것은 ✕ 로 빼고, 아래 선택칸으로 더한다.
function ChipEditor({ title, values, options, labelOf, onChange, min = 0, empty = '지정 안 됨' }) {
  const rest = options.filter(o => !values.includes(o.uri))
  return (
    <Section title={title} count={values.length || null}>
      {values.length === 0 && <span className="detail-none">{empty}</span>}
      <div className="ie-chips">
        {values.map(v => (
          <span className="ie-chip" key={v} title={v}>
            {labelOf(v)}
            {values.length > min && (
              <button className="ie-chip-x" onClick={() => onChange(values.filter(x => x !== v))}
                      title="빼기" aria-label="빼기">✕</button>
            )}
          </span>
        ))}
      </div>
      {rest.length > 0 && (
        <select className="ie-input ie-class-add" value="" onChange={e => e.target.value && onChange([...values, e.target.value])}>
          <option value="">+ 추가</option>
          {rest.map(o => <option key={o.uri} value={o.uri}>{o.label}</option>)}
        </select>
      )}
    </Section>
  )
}

function useClassOptions(ontology, lang, exclude = []) {
  return useMemo(() => Object.values(ontology.classes)
    .filter(c => !exclude.includes(c.uri))
    .map(c => ({ uri: c.uri, label: getDisplayName(c, lang) }))
    .sort((a, b) => a.label.localeCompare(b.label)),
  [ontology.classes, lang, exclude.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps
}

// 하위 Class 들. 상위로 고르면 순환이 생기므로 후보에서 뺀다.
function descendants(ontology, uri, seen = new Set()) {
  ontology.classes[uri]?.subClasses.forEach(s => { if (!seen.has(s)) { seen.add(s); descendants(ontology, s, seen) } })
  return seen
}

export function ClassEditor({ ontology, uri, lang, onChange }) {
  const cls = ontology.classes[uri]
  const data = { labels: cls.labels, comments: cls.comments, superClasses: cls.superClasses }
  const patch = p => onChange('class', uri, { ...data, ...p })
  const options = useClassOptions(ontology, lang, [uri, ...descendants(ontology, uri)])
  return (
    <>
      <TextFields item={cls} ontology={ontology} patch={patch} />
      <ChipEditor title="SuperClass" values={cls.superClasses} options={options}
                  labelOf={u => (ontology.classes[u] ? getDisplayName(ontology.classes[u], lang) : shorten(u, ontology.prefixes))}
                  onChange={superClasses => patch({ superClasses })} />
    </>
  )
}

export function PropertyEditor({ ontology, uri, type, lang, onChange }) {
  const isObj = type === 'objectProperty'
  const prop  = isObj ? ontology.objectProperties[uri] : ontology.dataProperties[uri]
  const base  = { labels: prop.labels, comments: prop.comments, domains: prop.domains, ranges: prop.ranges, superProps: prop.superProps ?? [] }
  if (isObj) { base.inverseOf = prop.inverseOf; base.characteristics = prop.characteristics }
  const patch = p => onChange(type, uri, { ...base, ...p })
  const classOptions = useClassOptions(ontology, lang)
  const className = u => (ontology.classes[u] ? getDisplayName(ontology.classes[u], lang) : shorten(u, ontology.prefixes))
  const others = Object.values(ontology.objectProperties).filter(p => p.uri !== uri)
    .sort((a, b) => getDisplayName(a, lang).localeCompare(getDisplayName(b, lang)))

  const sameKind = Object.values(isObj ? ontology.objectProperties : ontology.dataProperties)
  const blocked = new Set([uri])
  for (let grew = true; grew;) {            // 자기 하위 속성은 상위로 고를 수 없다(순환 방지)
    grew = false
    sameKind.forEach(p => { if (!blocked.has(p.uri) && (p.superProps ?? []).some(s => blocked.has(s))) { blocked.add(p.uri); grew = true } })
  }
  const superOptions = sameKind.filter(p => !blocked.has(p.uri))
    .map(p => ({ uri: p.uri, label: getDisplayName(p, lang) }))
    .sort((a, b) => a.label.localeCompare(b.label))

  return (
    <>
      <TextFields item={prop} ontology={ontology} patch={patch} />
      <ChipEditor title="SuperProperty" values={prop.superProps ?? []} options={superOptions}
                  labelOf={u => { const p = (isObj ? ontology.objectProperties : ontology.dataProperties)[u]; return p ? getDisplayName(p, lang) : shorten(u, ontology.prefixes) }}
                  onChange={superProps => patch({ superProps })} />
      <ChipEditor title="Domain" values={prop.domains} options={classOptions} labelOf={className}
                  onChange={domains => patch({ domains })} />
      {isObj ? (
        <ChipEditor title="Range" values={prop.ranges} options={classOptions} labelOf={className}
                    onChange={ranges => patch({ ranges })} />
      ) : (
        <ChipEditor title="Range (XSD)" values={prop.ranges}
                    options={XSD_TYPES.map(t => ({ uri: t.uri, label: t.label }))}
                    labelOf={u => XSD_TYPES.find(t => t.uri === u)?.label ?? shorten(u, ontology.prefixes)}
                    onChange={ranges => patch({ ranges })} />
      )}
      {isObj && (
        <>
          <Section title="InverseOf">
            <select className="ie-input" value={prop.inverseOf[0] ?? ''}
                    onChange={e => patch({ inverseOf: e.target.value ? [e.target.value] : [] })}>
              <option value="">없음</option>
              {others.map(p => <option key={p.uri} value={p.uri}>{getDisplayName(p, lang)}</option>)}
            </select>
          </Section>
          <Section title="Characteristics">
            <div className="ie-toggles">
              {CHARACTERISTICS.map(c => {
                const on = prop.characteristics.includes(c)
                return (
                  <button key={c} className={`ie-toggle${on ? ' is-on' : ''}`} aria-pressed={on}
                          onClick={() => patch({ characteristics: on ? prop.characteristics.filter(x => x !== c) : [...prop.characteristics, c] })}>
                    {c}
                  </button>
                )
              })}
            </div>
          </Section>
        </>
      )}
    </>
  )
}
