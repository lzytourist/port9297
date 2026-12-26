"use client";

import { useRouter } from "next/navigation";
import Link, { type LinkProps } from "@cloudscape-design/components/link";

/** A link to a page of this console that navigates without reloading. */
export function ConsoleLink({ href, children, fontSize }: { href: string; children: React.ReactNode; fontSize?: LinkProps.FontSize }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      fontSize={fontSize}
      onFollow={(e) => {
        e.preventDefault();
        router.push(href);
      }}
    >
      {children}
    </Link>
  );
}
