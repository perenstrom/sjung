"use client";

import { useState } from "react";
import { unstable_rethrow } from "next/navigation";

import { leaveGroup } from "@/app/actions/groups";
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

/** "Lämna grupp": Leaving a Group, once the User confirms. The action sends them on to another Group. */
export function LeaveGroupDialog({ group }: { group: { name: string; slug: string } }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(formData: FormData) {
    try {
      await leaveGroup(formData);
    } catch (err) {
      // leaveGroup ends in a redirect, which Next rejects with; let it through to navigate.
      unstable_rethrow(err);
      setError(getThrownMessage(err, "Kunde inte lämna gruppen"));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Lämna grupp
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Lämna gruppen?</DialogTitle>
          <DialogDescription>
            Du lämnar <strong>{group.name}</strong> och förlorar dina behörigheter och roller där. Det du har lagt till
            ligger kvar i gruppen. Du kan bara gå med igen om någon bjuder in dig på nytt.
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
              Lämna grupp
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
