import Link from "next/link";

import { CreateGroupDialog } from "@/components/CreateGroupDialog";
import { LeaveGroupDialog } from "@/components/account/LeaveGroupDialog";
import { OpenGroupLink } from "@/components/account/OpenGroupLink";
import { groupSettingsPath } from "@/lib/groups/routes";

/** One of the User's Groups as Mitt konto lists it. */
export type AccountGroup = { id: string; name: string; slug: string; canLeave: boolean };

/**
 * "Grupper" on the account page: the User's Groups, each opening its Home,
 * with Leaving a Group on those they didn't create. The Creator can't leave,
 * so their Groups point at Group settings instead, where they can delete it.
 */
export function AccountGroupsSection({ groups }: { groups: AccountGroup[] }) {
  return (
    <section className="max-w-xl space-y-4">
      <h2 className="text-lg font-semibold">Grupper</h2>
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">Du är inte med i någon grupp än.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {groups.map((group) => (
            <li key={group.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
              <OpenGroupLink slug={group.slug} name={group.name} />
              {group.canLeave ? (
                <LeaveGroupDialog group={group} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Som administratör kan du inte lämna gruppen, bara ta bort den i{" "}
                  <Link href={groupSettingsPath(group.slug)} className="underline underline-offset-4">
                    Gruppinställningar
                  </Link>
                  .
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <div>
        <CreateGroupDialog />
      </div>
    </section>
  );
}
