"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { setActiveGroup } from "@/app/actions/groups";
import { groupPath } from "@/lib/groups/routes";
import { switchGroup } from "@/lib/sidebar-navigation";

/** A Group's name linking to its Home, making it the Default group on the way, as the Group switcher does. */
export function OpenGroupLink({ slug, name }: { slug: string; name: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <Link
      href={groupPath(slug)}
      aria-disabled={isPending || undefined}
      className="font-medium underline-offset-4 hover:underline"
      onClick={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const error = await switchGroup(slug, {
            setActiveGroup,
            navigate: (href) => router.push(href),
            onSwitched: () => {},
          });
          if (error) {
            toast.error(error);
          }
        });
      }}
    >
      {name}
    </Link>
  );
}
