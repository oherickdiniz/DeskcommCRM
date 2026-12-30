"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/hooks/i18n/useT";

interface TabItem {
  label: string;
  href: string;
}

interface TabNavProps {
  basePath: string;
  tabs: TabItem[];
}

export function TabNav({ basePath, tabs }: TabNavProps) {
  const t = useT();
  const pathname = usePathname();

  return (
    <div className="flex gap-0 overflow-x-auto border-b">
      {tabs.map((tab) => {
        const href = basePath + tab.href;
        // Overview matches exactly; others match as prefix
        const isActive = tab.href === ""
          ? pathname === basePath || pathname === basePath + "/"
          : pathname.startsWith(href);

        return (
          <Link
            key={tab.label}
            href={href}
            aria-current={isActive ? "page" : undefined}
            className={[
              "shrink-0 px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
              isActive
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/40",
            ].join(" ")}
          >
            {t(tab.label)}
          </Link>
        );
      })}
    </div>
  );
}
