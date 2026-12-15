import { useState } from 'react'
import { getDisplayName, getComments, shorten, localName } from '../utils/ttlParser'
import { InstanceTextEditor, InstanceDataEditor, InstanceClassEditor } from './InstanceEditor'
import { ClassEditor, PropertyEditor } from './SchemaEditor'
import { classDeleteChoices } from './RowEdit'
import PrefixSection from './PrefixSection'

function copyToClipboard(text, showToast) {
  navigator.clipboard.writeText(text).then(() => showToast('URI를 복사했습니다'))
}

function Section({ title, count, children }) {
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

function InstanceLink({ uri, ontology, onSelectInstance, lang }) {
  return (
    <button className="detail-instance" onClick={() => onSelectInstance(uri)} title={uri}>
      <span>
        {getDisplayName(ontology.instances[uri], lang)}
        {ontology.instances[uri].hint && <small className="detail-hint">{ontology.instances[uri].hint}</small>}
      </span>
    </button>
  )
}

// 수가 많은 목록은 나눠서 보여준다.
function Capped({ items, step = 50, children }) {
  const [limit, setLimit] = useState(step)
  return (
    <>
      {children(items.slice(0, limit))}
      {items.length > limit && (
        <button className="detail-more" onClick={() => setLimit(limit + step * 4)}>
          더 보기 ({(items.length - limit).toLocaleString()}개 남음)
        </button>
      )}
    </>
  )
}

// 인스턴스의 연결표. 클래스 상세의 표와 같이 왼쪽에서 오른쪽으로 읽는다.
function LinkTable({ links, incoming, ontology, onSelectInstance, onSelectProperty, lang }) {
  return (
    <Capped items={links}>
      {shown => (
        <div className="rel">
          <div className="rel-row rel-head">
            <span>{incoming ? 'Instance' : 'Property'}</span>
            <span />
            <span>{incoming ? 'Property' : 'Instance'}</span>
          </div>
          {shown.map(({ p, id }) => {
            const prop = ontology.objectProperties[p]
            const name = (
              <div>
                {prop
                  ? <button className="detail-prop detail-prop--obj" onClick={() => onSelectProperty(p, 'objectProperty')} title={p}>{getDisplayName(prop, lang)}</button>
                  : <span className="detail-datatype" title={p}>{shorten(p, ontology.prefixes)}</span>}
              </div>
            )
            const other = <div><InstanceLink uri={id} ontology={ontology} onSelectInstance={onSelectInstance} lang={lang} /></div>
            return (
              <div className="rel-row" key={`${p} ${id}`}>
                {incoming ? other : name}
                <span className="rel-arrow" aria-hidden="true">→</span>
                {incoming ? name : other}
              </div>
            )
          })}
        </div>
      )}
    </Capped>
  )
}

// 클래스는 그래프의 노드처럼 동그라미를 붙인 링크, 데이터 타입 등은 고정폭 글자
function Target({ uri, ontology, onSelectClass, lang }) {
  const cls = ontology.classes[uri]
  if (!cls) return <span className="detail-datatype" title={uri}>{shorten(uri, ontology.prefixes)}</span>
  return (
    <button className="detail-class" onClick={() => onSelectClass(uri)} title={uri}>
      {getDisplayName(cls, lang) || localName(uri)}
    </button>
  )
}

function TargetList({ uris, ...rest }) {
  if (!uris.length) return <span className="detail-none">지정 안 됨</span>
  return (
    <ul className="detail-list">
      {uris.map(u => <li key={u}><Target uri={u} {...rest} /></li>)}
    </ul>
  )
}

// 속성 관계표. 항상 왼쪽에서 오른쪽(Domain → Range)으로 읽는다.
//   나가는 관계: Property → Range / 들어오는 관계: Domain → Property
function PropTable({ uris, map, type, direction, ontology, onSelectProperty, onSelectClass, lang }) {
  const incoming = direction === 'in'
  const links = { ontology, onSelectClass, lang }
  return (
    <div className="rel">
      <div className="rel-row rel-head">
        <span>{incoming ? 'Domain' : 'Property'}</span>
        <span />
        <span>{incoming ? 'Property' : 'Range'}</span>
      </div>
      {uris.map(uri => {
        const prop = map[uri]
        if (!prop) return null
        const comment = getComments(prop, lang)[0]
        const name = (
          <div>
            <button className={`detail-prop detail-prop--${type === 'objectProperty' ? 'obj' : 'data'}`}
                    onClick={() => onSelectProperty(uri, type)} title={uri}>
              {getDisplayName(prop, lang)}
            </button>
          </div>
        )
        const classes = <div><TargetList uris={incoming ? prop.domains : prop.ranges} {...links} /></div>
        return (
          <div className="rel-row" key={uri}>
            {incoming ? classes : name}
            <span className="rel-arrow" aria-hidden="true">→</span>
            {incoming ? name : classes}
            {prop.characteristics?.length > 0 && <div className="rel-note">{prop.characteristics.join(', ')}</div>}
            {comment && <div className="rel-note">{comment}</div>}
          </div>
        )
      })}
    </div>
  )
}

// 삭제 확인. 헤더 아래에 한 줄 전체를 쓰는 상자로 띄운다.
// choices 가 있으면(Class) 삭제 방법을 고르게 한다: [{ label, opts }]
function DeleteConfirm({ label, warning, choices, onDelete, onCancel }) {
  const list = choices ?? [{ label: '삭제', opts: undefined }]
  return (
    <div className="delete-box" role="alertdialog" aria-label="삭제 확인">
      <p className="delete-box-msg">
        “{label}” 삭제할까요?
        {warning && <span className="delete-box-warn">{warning}</span>}
      </p>
      <div className="delete-box-btns">
        {list.map((c, i) => (
          <button key={c.label} type="button"
                  className={`tree-confirm-btn ${i === 0 ? 'tree-confirm-btn--danger' : 'tree-confirm-btn--warn'}`}
                  onClick={() => onDelete(c.opts)}>{c.label}</button>
        ))}
        <button type="button" className="tree-confirm-btn" onClick={onCancel}>취소</button>
      </div>
    </div>
  )
}

function Header({ type, kind, label, uri, showToast, onEdit, onDelete, deleteWarning, deleteChoices, onClose }) {
  // 다른 항목으로 바뀌면 확인 상자는 닫힌다
  const [confirmFor, setConfirmFor] = useState(null)
  const confirming = !!onDelete && confirmFor === uri
  return (
    <header className="detail-header">
      <div className="detail-topline">
        <span className={`detail-kind detail-kind--${type}`}>{kind}</span>
        <div className="detail-actions">
          {onEdit && <button className="text-btn text-btn--edit" onClick={onEdit}>편집</button>}
          {onDelete && (
            <button className={`text-btn text-btn--danger${confirming ? ' is-active' : ''}`}
                    onClick={() => setConfirmFor(confirming ? null : uri)}>삭제</button>
          )}
          <button className="icon-btn" onClick={onClose} title="닫기" aria-label="닫기">✕</button>
        </div>
      </div>
      <h2>{label}</h2>
      {uri && (
        <div className="detail-uri">
          <span className="detail-uri-text">{uri}</span>
          <button className="copy-btn" onClick={() => copyToClipboard(uri, showToast)} title="URI 복사">⧉</button>
        </div>
      )}
      {confirming && (
        <DeleteConfirm label={label} warning={deleteWarning} choices={deleteChoices}
                       onDelete={onDelete} onCancel={() => setConfirmFor(null)} />
      )}
    </header>
  )
}

// ── 온톨로지 개요: owl:Ontology 에 붙은 제목·설명·버전·imports 와 그 밖의 어노테이션, 항목 수 ──
const NS = {
  dc: 'http://purl.org/dc/elements/1.1/', dct: 'http://purl.org/dc/terms/',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#', owl: 'http://www.w3.org/2002/07/owl#',
  skos: 'http://www.w3.org/2004/02/skos/core#',
}
const TITLE_P = [NS.dct + 'title', NS.dc + 'title', NS.rdfs + 'label', NS.skos + 'prefLabel']
const DESC_P  = [NS.dct + 'description', NS.dc + 'description', NS.rdfs + 'comment', NS.skos + 'definition', NS.dct + 'abstract']
const VERSION_P = [NS.owl + 'versionInfo', NS.owl + 'versionIRI', NS.owl + 'priorVersion']
const IMPORTS_P = NS.owl + 'imports'

// 지금 언어 → 언어 없음 → 아무 언어 순으로 고른다.
function pickLang(items, lang) {
  if (!items.length) return []
  for (const want of [lang, '']) {
    const hit = items.filter(i => i.lang === want)
    if (hit.length) return hit
  }
  return items.filter(i => i.lang === items[0].lang)
}

function OntologyOverview({ ontology, lang, fileName, showToast, onClose, onUpdatePrefixes }) {
  const info = ontology.ontologyInfo?.[0]
  const anns = info?.annotations ?? []
  const byP = ps => ps.flatMap(p => anns.filter(a => a.p === p))
  const titleP = TITLE_P.find(p => anns.some(a => a.p === p))
  const title  = titleP ? pickLang(anns.filter(a => a.p === titleP), lang)[0].value : (fileName || '온톨로지')
  const descP  = DESC_P.find(p => anns.some(a => a.p === p))
  const descs  = descP ? pickLang(anns.filter(a => a.p === descP), lang) : []
  const version = byP(VERSION_P)
  const imports = anns.filter(a => a.p === IMPORTS_P)
  const shown = new Set([titleP, descP, ...VERSION_P, IMPORTS_P])
  const rest = anns.filter(a => !shown.has(a.p))
  const name = p => shorten(p, ontology.prefixes)
  const counts = [
    ['Classes', Object.keys(ontology.classes).length],
    ['Object Properties', Object.keys(ontology.objectProperties).length],
    ['Data Properties', Object.keys(ontology.dataProperties).length],
    ['Instances', Object.keys(ontology.instances).length],
  ]
  const values = list => (
    <dl className="detail-values">
      {list.map((a, i) => (
        <div key={i}>
          <dt title={a.p}>{name(a.p)}</dt>
          <dd>
            {a.iri ? <span className="detail-datatype">{a.value}</span> : a.value}
            {a.lang && <span className="detail-lang">{a.lang}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )

  return (
    <div className="detail-panel">
      <div className="detail-content">
        <Header type="ontology" kind="Ontology" label={title} uri={info?.uri || ''} showToast={showToast} onClose={onClose} />

        {!info && (
          <Section title="Overview">
            <p className="detail-none">이 파일에는 온톨로지 정보(owl:Ontology)가 없습니다.</p>
          </Section>
        )}

        {descs.length > 0 && (
          <Section title="Description">
            {descs.map((d, i) => <p key={i} className="detail-comment">{d.value}</p>)}
          </Section>
        )}

        {version.length > 0 && <Section title="Version">{values(version)}</Section>}

        {imports.length > 0 && (
          <Section title="Imports" count={imports.length}>
            <ul className="detail-list">
              {imports.map(a => <li key={a.value}><span className="detail-datatype">{a.value}</span></li>)}
            </ul>
          </Section>
        )}

        {rest.length > 0 && <Section title="Annotations" count={rest.length}>{values(rest)}</Section>}

        <Section title="Prefixes" count={Object.keys(ontology.prefixes).length || null}>
          <PrefixSection ontology={ontology} onUpdate={onUpdatePrefixes} showToast={showToast} />
        </Section>

        <Section title="Contents">
          <dl className="overview-counts">
            {counts.map(([k, n]) => (
              <div key={k}><dt>{k}</dt><dd>{n.toLocaleString()}</dd></div>
            ))}
          </dl>
        </Section>
      </div>
    </div>
  )
}

export default function DetailPanel({ ontology, selectedItem, onSelectClass, onSelectProperty, onSelectInstance, showToast, lang, onDelete, onEdit, onClose, onUpdateInstance, onUpdateTypes, onUpdateSchema, onUpdatePrefixes, fileName }) {
  if (!ontology || !selectedItem) return null

  const { type, uri } = selectedItem
  if (type === 'ontology') return <OntologyOverview ontology={ontology} lang={lang} fileName={fileName} showToast={showToast} onClose={onClose} onUpdatePrefixes={onUpdatePrefixes} />
  const links = { ontology, onSelectClass, lang }

  if (type === 'instance') {
    const inst = ontology.instances[uri]
    if (!inst) return null
    const comments = getComments(inst, lang)
    const types = inst.types.filter(t => ontology.classes[t])
    const linkProps = { ontology, onSelectInstance, onSelectProperty, lang }
    const editing = !!onUpdateInstance

    return (
      <div className="detail-panel">
        <div className="detail-content" key={uri}>
          <Header type="instance" kind="Instance" label={getDisplayName(inst, lang)} uri={uri}
                  showToast={showToast} onClose={onClose}
                  onDelete={onDelete && (() => onDelete(uri, 'instance'))} />

          {editing ? (
            <InstanceTextEditor ontology={ontology} uri={uri} onChange={onUpdateInstance} />
          ) : comments.length > 0 && (
            <Section title="Description">
              {comments.map((c, i) => <p key={i} className="detail-comment">{c}</p>)}
            </Section>
          )}

          {editing ? (
            <InstanceClassEditor ontology={ontology} uri={uri} lang={lang} onChange={onUpdateTypes} />
          ) : (
            <Section title="Class">
              <TargetList uris={types} {...links} />
            </Section>
          )}

          {editing && (
            <InstanceDataEditor ontology={ontology} uri={uri} lang={lang} onChange={onUpdateInstance}
                                onSelectInstance={onSelectInstance} />
          )}

          {!editing && inst.values.length > 0 && (
            <Section title="Data Values" count={inst.values.length}>
              <Capped items={inst.values}>
                {shown => (
                  <dl className="detail-values">
                    {shown.map((v, i) => {
                      const prop = ontology.dataProperties[v.p]
                      return (
                        <div key={i}>
                          <dt title={v.p}>{prop ? getDisplayName(prop, lang) : shorten(v.p, ontology.prefixes)}</dt>
                          <dd>
                            {v.iri ? <span className="detail-datatype">{shorten(v.value, ontology.prefixes)}</span> : v.value}
                            {v.lang && <span className="detail-lang">{v.lang}</span>}
                          </dd>
                        </div>
                      )
                    })}
                  </dl>
                )}
              </Capped>
            </Section>
          )}

          {!editing && inst.out.length > 0 && (
            <Section title="Relations (Outbound)" count={inst.out.length}>
              <LinkTable links={inst.out} {...linkProps} />
            </Section>
          )}

          {inst.in.length > 0 && (
            <Section title="Relations (Inbound)" count={inst.in.length}>
              <LinkTable links={inst.in} incoming {...linkProps} />
            </Section>
          )}
        </div>
      </div>
    )
  }

  if (type === 'class') {
    const cls = ontology.classes[uri]
    if (!cls) return null
    const comments = getComments(cls, lang)
    const members = ontology.instancesOf[uri] ?? []
    const deleteInfo = classDeleteChoices(ontology, uri)
    const table = (uris, map, propType, direction) => (
      <PropTable uris={uris} map={map} type={propType} direction={direction}
                 onSelectProperty={onSelectProperty} {...links} />
    )

    return (
      <div className="detail-panel">
        <div className="detail-content">
          <Header type="class" kind="Class" label={getDisplayName(cls, lang)} uri={uri} showToast={showToast}
                  onEdit={onEdit && (() => onEdit('class', uri))} onDelete={onDelete && (opts => onDelete(uri, 'class', opts))}
                  deleteWarning={deleteInfo.note || undefined} deleteChoices={deleteInfo.choices} onClose={onClose} />

          {onUpdateSchema ? (
            <ClassEditor ontology={ontology} uri={uri} lang={lang} onChange={onUpdateSchema} />
          ) : (
            <>
              {comments.length > 0 && (
                <Section title="Description">
                  {comments.map((c, i) => <p key={i} className="detail-comment">{c}</p>)}
                </Section>
              )}
              {cls.superClasses.length > 0 && (
            <Section title="SuperClass">
              <TargetList uris={cls.superClasses} {...links} />
            </Section>
          )}
            </>
          )}

          {cls.subClasses.length > 0 && (
            <Section title="SubClass" count={cls.subClasses.length}>
              <TargetList uris={cls.subClasses} {...links} />
            </Section>
          )}

          {cls.outObjProps.length > 0 && (
            <Section title="Object Properties (Outbound)" count={cls.outObjProps.length}>
              {table(cls.outObjProps, ontology.objectProperties, 'objectProperty', 'out')}
            </Section>
          )}

          {cls.inObjProps.length > 0 && (
            <Section title="Object Properties (Inbound)" count={cls.inObjProps.length}>
              {table(cls.inObjProps, ontology.objectProperties, 'objectProperty', 'in')}
            </Section>
          )}

          {cls.dataProps.length > 0 && (
            <Section title="Data Properties" count={cls.dataProps.length}>
              {table(cls.dataProps, ontology.dataProperties, 'dataProperty', 'out')}
            </Section>
          )}

          {members.length > 0 && (
            <Section title="Instances" count={members.length.toLocaleString()}>
              <Capped key={uri} items={members} step={20}>
                {shown => (
                  <ul className="detail-list">
                    {shown.map(u => (
                      <li key={u}><InstanceLink uri={u} ontology={ontology} onSelectInstance={onSelectInstance} lang={lang} /></li>
                    ))}
                  </ul>
                )}
              </Capped>
            </Section>
          )}

          {!members.length && !cls.superClasses.length && !cls.subClasses.length &&
           !cls.outObjProps.length && !cls.inObjProps.length && !cls.dataProps.length && (
            <Section title="Relation">
              <p className="detail-comment">연결된 관계나 속성이 없습니다.</p>
            </Section>
          )}
        </div>
      </div>
    )
  }

  // 속성 상세
  const isObj = type === 'objectProperty'
  const prop  = isObj ? ontology.objectProperties[uri] : ontology.dataProperties[uri]
  if (!prop) return null
  const comments = getComments(prop, lang)

  return (
    <div className="detail-panel">
      <div className="detail-content">
        <Header type={isObj ? 'obj' : 'data'} kind={isObj ? 'Object Property' : 'Data Property'} label={getDisplayName(prop, lang)} uri={uri}
                showToast={showToast} onEdit={onEdit && (() => onEdit(type, uri))} onDelete={onDelete && (() => onDelete(uri, type))} onClose={onClose} />

        {onUpdateSchema ? (
          <PropertyEditor ontology={ontology} uri={uri} type={type} lang={lang} onChange={onUpdateSchema} />
        ) : (
          <>
        {comments.length > 0 && (
          <Section title="Description">
            {comments.map((c, i) => <p key={i} className="detail-comment">{c}</p>)}
          </Section>
        )}

        <Section title="Relation">
          <div className="flow">
            <div className="flow-end">
              <span className="flow-label">Domain</span>
              <TargetList uris={prop.domains} {...links} />
            </div>
            <div className={`flow-link flow-link--${isObj ? 'obj' : 'data'}`}>{getDisplayName(prop, lang)}</div>
            <div className="flow-end">
              <span className="flow-label">Range</span>
              <TargetList uris={prop.ranges} {...links} />
            </div>
          </div>
        </Section>

        {(() => {
          const map  = isObj ? ontology.objectProperties : ontology.dataProperties
          const sups = (prop.superProps ?? []).filter(u => map[u])
          const subs = Object.values(map).filter(p => (p.superProps ?? []).includes(uri)).map(p => p.uri)
          const list = (uris) => (
            <div className="detail-props" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {uris.map(u => (
                <button key={u} className={`detail-prop detail-prop--${isObj ? 'obj' : 'data'}`}
                        onClick={() => onSelectProperty(u, type)} title={u}>{getDisplayName(map[u], lang)}</button>
              ))}
            </div>
          )
          return (
            <>
              {sups.length > 0 && <Section title="SuperProperty">{list(sups)}</Section>}
              {subs.length > 0 && <Section title="SubProperty" count={subs.length}>{list(subs)}</Section>}
            </>
          )
        })()}

        {isObj && prop.characteristics.length > 0 && (
          <Section title="Characteristics">
            <p className="detail-comment">{prop.characteristics.join(', ')}</p>
          </Section>
        )}

        {isObj && prop.inverseOf.length > 0 && (
          <Section title="InverseOf">
            <ul className="detail-list">
              {prop.inverseOf.map(u => <li key={u} title={u}>{shorten(u, ontology.prefixes)}</li>)}
            </ul>
          </Section>
        )}
          </>
        )}
      </div>
    </div>
  )
}
