interface BrandProps {
  subtitle?: string
}

export function Brand({ subtitle = '2.5D 虚拟社交空间 · 官服' }: BrandProps) {
  return (
    <div className="brand">
      <img className="brand-mark" src="/favicon.svg" width="42" height="42" alt="" />
      <div>
        <h1>
          LiveHouse<span>Stage</span>
        </h1>
        <p>{subtitle}</p>
      </div>
    </div>
  )
}
