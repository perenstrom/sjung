"use client";

import { useState } from "react";
import { unstable_rethrow } from "next/navigation";
import { useControllableOpen } from "@/hooks/use-controllable-open";
import { deleteGroup, deleteGroupAndLeave } from "@/app/actions/groups";
import { getThrownMessage } from "@/lib/getThrownMessage";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type GroupRow = {
  id: string;
  name: string;
  slug: string;
};

export function DeleteGroupDialog({
  group,
  leaveAfterDelete = false,
  open: openControlled,
  onOpenChange: onOpenChangeExternal,
}: {
  group: GroupRow;
  /** Leave for the app hub once the Group is gone: set it on the Group's own pages, which go with it. */
  leaveAfterDelete?: boolean;
  /** Pass to open it from elsewhere, e.g. a menu item; it then renders no trigger button. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const { open, setOpen, isControlled } = useControllableOpen({
    open: openControlled,
    onOpenChange: onOpenChangeExternal,
    onClose: () => setError(null),
  });

  async function handleSubmit(formData: FormData) {
    try {
      await (leaveAfterDelete ? deleteGroupAndLeave : deleteGroup)(formData);
      setOpen(false);
    } catch (err) {
      // deleteGroupAndLeave ends in a redirect, which Next rejects with; let it through to navigate.
      unstable_rethrow(err);
      setError(getThrownMessage(err, "Kunde inte ta bort grupp"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {isControlled ? null : (
        <DialogTrigger asChild>
          <Button variant="destructive" size="sm">
            Ta bort
          </Button>
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ta bort grupp?</DialogTitle>
          <DialogDescription>
            Gruppen <strong>{group.name}</strong> tas bort permanent. All data som hör till gruppen raderas. Detta går
            inte att ångra.
          </DialogDescription>
        </DialogHeader>
        <form action={handleSubmit}>
          <input type="hidden" name="groupSlug" value={group.slug} />
          {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Avbryt
            </Button>
            <Button type="submit" variant="destructive">
              Ta bort
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
