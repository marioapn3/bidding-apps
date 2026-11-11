export default function PageHeader({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return <header className="page-header"><div><h1>{title}</h1><p className="serif-sub">{description}</p></div>{children && <div className="page-actions">{children}</div>}</header>;
}
