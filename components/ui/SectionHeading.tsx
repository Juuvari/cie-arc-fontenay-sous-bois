export function SectionHeading({
  kicker,
  title,
}: {
  kicker: string
  title: string
}) {
  return (
    <div className="mb-7">
      <p className="eyebrow-caps mb-2 text-laiton">{kicker}</p>
      <h2 className="mb-3 text-3xl">{title}</h2>
      <div className="h-px w-[54px] bg-laiton" />
    </div>
  )
}
