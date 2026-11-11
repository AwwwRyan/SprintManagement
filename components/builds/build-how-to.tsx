"use client";

/** "How to add a build": share on Teams, copy the file's link, add it here. */
import Image from "next/image";
import { BUILDS_SHOWN } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[1.75rem_1fr] gap-x-3 gap-y-2">
      <span className="flex size-7 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground" aria-hidden>
        {n}
      </span>
      <div className="grid gap-2 pt-0.5">
        <p className="font-medium">{title}</p>
        {children}
      </div>
    </li>
  );
}

export function BuildHowToDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>How to add a build</DialogTitle>
          <DialogDescription>The file stays on Teams; this page keeps its link, so everyone can find the latest build of each app.</DialogDescription>
        </DialogHeader>
        <ol className="grid gap-5 text-sm">
          <Step n={1} title="Share the build on Teams as usual">
            <p className="text-muted-foreground">Upload the .zip / .apk / .ipa in your team chat or channel.</p>
          </Step>
          <Step n={2} title="Copy the file's link">
            <p className="text-muted-foreground">
              Hover over the file, click <span className="font-medium text-foreground">⋯</span> (1), then <span className="font-medium text-foreground">Copy link</span> (2).
            </p>
            <Image
              src="/help/teams-copy-link.png"
              alt="Teams file menu: the three-dot button next to the file opens a menu; Copy link is highlighted."
              width={645}
              height={345}
              className="h-auto w-full max-w-md rounded-lg border"
            />
          </Step>
          <Step n={3} title="Add it here">
            <p className="text-muted-foreground">
              Click <span className="font-medium text-foreground">Add a build</span>, or <span className="font-medium text-foreground">+ Add</span> under the app and
              Staging / Demo. Enter the version, paste the link into <span className="font-medium text-foreground">Teams link</span>, pick the release and tick the
              tasks in this build. Add notes on what to test.
            </p>
          </Step>
          <Step n={4} title="Done">
            <p className="text-muted-foreground">
              It shows as <span className="font-medium text-foreground">Latest</span> for that app and environment; the last {BUILDS_SHOWN} stay listed. Testers use
              <span className="font-medium text-foreground"> Open</span> or <span className="font-medium text-foreground">Copy</span>.
            </p>
          </Step>
        </ol>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Got it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
