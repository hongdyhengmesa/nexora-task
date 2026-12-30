export default function Brand({ sidebar = false }: { sidebar?: boolean }) {
  return (
    <span className="nexora-brand" role="img" aria-label="Nexora">
      <img src="/nexora.svg" alt="" width={sidebar ? 36 : 46} height={sidebar ? 36 : 46} />
      <span className={sidebar ? 'sidebar-label' : undefined}>Nexora</span>
    </span>
  );
}
