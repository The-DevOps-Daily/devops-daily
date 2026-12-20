'use client';

import { memo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/theme-toggle';
import { CommandPalette } from '@/components/command-palette';
import { DropdownTrigger } from './dropdown-trigger';
import { AccountButton } from './account-button';
import { mainNavigation, dropdownNavigation } from './nav-items';
import { Wrench, MoreHorizontal } from 'lucide-react';

// Memoized: opening the mobile menu re-renders the header, not these links.
export const DesktopNavigation = memo(function DesktopNavigation() {
  const pathname = usePathname() ?? '';
  const current = (href: string) =>
    href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <>
      {/* Desktop Navigation */}
      <div className="hidden lg:flex lg:items-center lg:gap-1">
        {/* Main Navigation Links */}
        {mainNavigation.map((item) => (
          // External entries leave the site, so they render as a plain anchor
          // with the usual noopener guard rather than a client-routed Link.
          <Link
            key={item.href}
            href={item.href}
            target={item.external ? '_blank' : undefined}
            rel={item.external ? 'noopener noreferrer' : undefined}
            aria-current={current(item.href) ? 'page' : undefined}
            className={cn(
              'flex items-center gap-2 px-3 xl:px-4 py-2.5 text-sm font-medium rounded-xl transition-all duration-300',
              'hover:bg-primary/8 hover:text-primary hover:shadow-sm',
              'relative',
              current(item.href) && 'text-primary'
            )}
          >
            <item.icon className="w-4 h-4" />
            {/* Home is icon-only until xl so five links fit at lg. */}
            <span className={item.href === '/' ? 'sr-only xl:not-sr-only' : undefined}>
              {item.label}
            </span>
            {item.badge && (
              <span className="absolute -top-2 -right-2 whitespace-nowrap px-1.5 py-0.5 bg-primary text-primary-foreground text-[10px] leading-3 rounded-full font-medium">
                {item.badge}
              </span>
            )}
          </Link>
        ))}

        {/* Separator */}
        <div className="w-px h-6 mx-2 bg-border/50" />

        {/* Dropdown Navigation */}
        <DropdownTrigger label="Tools" sections={dropdownNavigation.tools} icon={Wrench} />
        <DropdownTrigger label="More" sections={dropdownNavigation.more} icon={MoreHorizontal} />
      </div>

      {/* Right side */}
      <div className="hidden lg:flex lg:flex-1 lg:items-center lg:justify-end lg:gap-x-3">
        <CommandPalette />
        <ThemeToggle />
        <AccountButton />
      </div>
    </>
  );
});
