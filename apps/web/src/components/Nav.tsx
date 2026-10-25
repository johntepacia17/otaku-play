import Link from 'next/link';
import { logoutAction } from '@/app/actions';

const links = [
  { href: '/news', label: 'News' },
  { href: '/rankings', label: 'Rankings' },
  { href: '/recommendations', label: 'Recs' },
  { href: '/anniversaries', label: 'On This Day' },
  { href: '/lists', label: 'Lists' },
  { href: '/posts', label: 'Posts' },
  { href: '/settings', label: 'Settings' },
];

export function Nav() {
  return (
    <header className="border-b border-[var(--border)] bg-[var(--panel)]">
      <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
        <span className="font-semibold tracking-tight">
          Otaku<span className="text-[var(--accent)]">Play</span> Studio
        </span>
        <nav className="flex gap-4 text-sm text-zinc-300">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="hover:text-white">
              {l.label}
            </Link>
          ))}
        </nav>
        <form action={logoutAction} className="ml-auto">
          <button className="text-sm text-zinc-400 hover:text-white">Sign out</button>
        </form>
      </div>
    </header>
  );
}
