"use client";

import { useRouter } from "next/navigation";
import Link from "@cloudscape-design/components/link";

/** A link to a page of this console that navigates without reloading. */
export function ConsoleLink({ href, children }: { href: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onFollow={(e) => {
        e.preventDefault();
        router.push(href);
      }}
    >
      {children}
    </Link>
  );
}
