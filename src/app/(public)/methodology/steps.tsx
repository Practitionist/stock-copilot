/** A numbered sequence drawn as one: down the page on a phone, across it where there is room. */
export function Steps({ label, steps }: { label: string; steps: readonly { title: string; text: string }[] }) {
  return (
    <ol aria-label={label} className="mt-5 grid lg:auto-cols-fr lg:grid-flow-col">
      {steps.map((s, i) => (
        <li key={s.title} className="relative border-l-2 border-rule-strong pb-6 pl-7 last:border-transparent last:pb-0 lg:border-t-2 lg:border-l-0 lg:pt-7 lg:pr-4 lg:pb-0 lg:pl-0 lg:last:border-rule-strong">
          <span aria-hidden className="absolute top-0 -left-[15px] flex size-7 items-center justify-center rounded-full border-2 border-ink bg-paper text-sm font-semibold lg:-top-[15px] lg:left-0">{i + 1}</span>
          <h3 className="text-lg">{s.title}</h3>
          <p className="mt-1 text-sm text-ink-soft">{s.text}</p>
        </li>
      ))}
    </ol>
  );
}
