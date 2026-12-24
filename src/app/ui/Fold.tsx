/** 「依据」页的一节：平时只露标题和一句结论，点开才看全文 */
import type { ComponentChildren } from 'preact'

export function Fold({
  id,
  title,
  say,
  class: cls = '',
  children,
}: {
  id?: string
  title: ComponentChildren
  /** 收着时露在外面的一句结论 */
  say: ComponentChildren
  class?: string
  children: ComponentChildren
}) {
  return (
    <section id={id} class="bs-fold">
      <details>
        <summary>
          <h2>{title}</h2>
          <p>{say}</p>
        </summary>
        <div class={`bs-fold-in ${cls}`}>{children}</div>
      </details>
    </section>
  )
}
