import { notFound } from "next/navigation";
import { BreadcrumbRegistrar } from "@/components/BreadcrumbRegistrar";
import { DeleteGroupDialog } from "@/components/DeleteGroupDialog";
import { EditGroupDialog } from "@/components/EditGroupDialog";
import { createGroupAncestor } from "@/lib/breadcrumbs";
import { findGroupAccess } from "@/lib/group-access";

type PageProps = {
  params: Promise<{ groupSlug: string }>;
};

/** Gruppinställningar: the Creator renames or deletes the Group. Not found for anyone else. */
export default async function GroupSettingsPage({ params }: PageProps) {
  const { groupSlug } = await params;
  const access = await findGroupAccess(groupSlug);
  if (!access?.can("manageGroup")) {
    notFound();
  }
  const { group } = access;

  return (
    <div className="max-w-2xl space-y-8">
      <BreadcrumbRegistrar
        trail={{
          visibility: "visible",
          ancestors: [createGroupAncestor(groupSlug, group.name)],
          tail: { kind: "static", label: "Gruppinställningar" },
        }}
      />
      <h1 className="text-2xl font-semibold">Gruppinställningar</h1>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Gruppnamn</h2>
        <p>{group.name}</p>
        <EditGroupDialog group={group} triggerLabel="Byt namn" />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Ta bort grupp</h2>
        <p className="text-sm text-muted-foreground">
          Gruppen tas bort permanent för alla medlemmar, med allt som hör till den. Det går inte att ångra.
        </p>
        <DeleteGroupDialog group={group} leaveAfterDelete />
      </section>
    </div>
  );
}
