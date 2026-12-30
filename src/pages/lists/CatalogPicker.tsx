// SPDX-License-Identifier: AGPL-3.0-or-later
// Well-known lists to add with one click, grouped by what they are about.
import { useQuery } from '@tanstack/react-query'
import { groupsQuery, listCatalogQuery, useCreateList } from '../../api/queries.ts'
import type { CatalogList, ListCategory } from '../../api/types.ts'
import { ActionError } from '../../components/forms.tsx'
import { Badge, Button, Card, ErrorState, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import styles from '../pages.module.css'

const ORDER: readonly ListCategory[] = [
  'ads',
  'trackers',
  'security',
  'bypass',
  'adult',
  'gambling',
  'social',
  'allow',
]

export function CatalogPicker({ onDone }: { onDone: () => void }) {
  const { t, fmt } = useI18n()
  const catalog = useQuery(listCatalogQuery)
  const groups = useQuery(groupsQuery)
  const create = useCreateList()
  const defaultGroup = groups.data?.items.find((g) => g.isDefault)?.id ?? 'default'

  const add = (item: CatalogList) => {
    create.mutate({ url: item.url, kind: item.kind, name: item.name, groups: [defaultGroup] })
  }

  return (
    <Card
      title={t.catalog.title}
      actions={
        <Button size="small" variant="ghost" onClick={onDone}>
          {t.common.close}
        </Button>
      }
    >
      <div className={styles.cardStack}>
        {catalog.data ? (
          <>
            <p className={styles.stepsIntro}>{t.catalog.intro(fmt.day(catalog.data.checked))}</p>
            <p role="status" className={styles.small}>
              {create.isSuccess ? t.catalog.added(create.data.name) : null}
            </p>
            <ActionError error={create.error} />
            {ORDER.map((category) => {
              const items = catalog.data.items.filter((item) => item.category === category)
              if (items.length === 0) return null
              return (
                <section
                  key={category}
                  className={styles.catalogGroup}
                  aria-labelledby={`catalog-${category}`}
                >
                  <h3 id={`catalog-${category}`}>{t.catalog.categories[category]}</h3>
                  <ul className={styles.catalogList}>
                    {items.map((item) => (
                      <li key={item.id} className={styles.catalogItem}>
                        <div className={styles.catalogText}>
                          <p className={styles.catalogName}>
                            <strong>{item.name}</strong>
                            {item.recommended ? (
                              <Badge tone="good">{t.catalog.recommended}</Badge>
                            ) : null}
                            {item.kind === 'allow' ? (
                              <Badge tone="patina">{t.lists.kinds.allow}</Badge>
                            ) : null}
                          </p>
                          <p>{item.description}</p>
                          <p className={styles.muted}>
                            {t.catalog.entries(fmt.number(item.entries))} · {item.license} ·{' '}
                            <a
                              href={item.homepage}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={t.catalog.homepageOf(item.name)}
                            >
                              {t.catalog.homepage}
                            </a>
                          </p>
                        </div>
                        {item.subscribed ? (
                          <Badge tone="neutral">{t.catalog.subscribed}</Badge>
                        ) : (
                          <Button
                            size="small"
                            aria-label={t.catalog.addOne(item.name)}
                            disabled={create.isPending}
                            onClick={() => {
                              add(item)
                            }}
                          >
                            {create.isPending && create.variables.url === item.url
                              ? t.common.saving
                              : t.common.add}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )
            })}
          </>
        ) : catalog.isError ? (
          <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
        ) : (
          <Loading />
        )}
      </div>
    </Card>
  )
}
