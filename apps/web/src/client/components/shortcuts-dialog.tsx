import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { AID_KEY } from "../lib/aid-key";
import { modShortcut } from "../lib/device";
import { Button } from "./button";
import { Kbd } from "./kbd";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

export const SHORTCUTS: [string, MessageDescriptor][] = [
  [modShortcut("K"), msg`Find cards and decks, or run a command`],
  ["N", msg`Add a card`],
  ["R", msg`Start review`],
  ["/", msg`Search`],
  [AID_KEY.label, msg`Peek at or show your hint`],
  ["Space", msg`Show the meaning, then Good`],
  ["1 – 4", msg`Forgot, Hard, Good, Easy`],
  ["Esc", msg`Leave review or close a sheet`],
];

/** The keys, on the machines that have them. Opened from the learner menu in the rail. */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, i18n } = useLingui();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t`Keyboard shortcuts`}</DialogTitle>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-base">
          {SHORTCUTS.map(([k, what]) => (
            <div key={k} className="contents">
              <dt>
                <Kbd className="h-6 px-2 text-xs">{k}</Kbd>
              </dt>
              <dd className="text-ink-secondary">{i18n._(what)}</dd>
            </div>
          ))}
        </dl>
        <DialogFooter>
          <Button onClick={onClose}>
            <Trans>Close</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
