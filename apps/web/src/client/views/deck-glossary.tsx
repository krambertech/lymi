import {
  type Announcements,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  type DeckGroup,
  type DeckRow,
  type DeckSort,
  dueBucket,
  rowState,
  splitForms,
} from "@lymi/client/deck-list";
import { type SectionActionId, sectionActions } from "@lymi/client/section-actions";
import { isolate, unisolate } from "@lymi/core";
import { clsx } from "clsx";
import {
  Archive,
  Check,
  ListChecks,
  Lock,
  LockOpen,
  MapPin,
  MoreHorizontal,
  PencilLine,
  Play,
  Plus,
  Settings2,
  Star,
} from "lucide-react";
import {
  type ButtonHTMLAttributes,
  Fragment,
  memo,
  type ReactNode,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button, IconButton } from "../components/button";
import { FieldText } from "../components/notation";
import { SectionRing } from "../components/section-ring";
import { StateIcon, stateMarks } from "../components/state-mark";
import { TermText } from "../components/term-text";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import type { Section, Sections } from "../lib/api";

const DAY = 86_400_000;

const startOfDay = (at: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** When one card is back, by calendar day: "later today", "tomorrow", "in 12 days". */
function backLabel(locale: string, due: number, now: number): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const days = Math.round((startOfDay(due) - startOfDay(now)) / DAY);
  if (days < 30) return rtf.format(Math.max(days, 0), "day");
  return rtf.format(Math.round(days / 30), "month");
}

/** The id a section's heading carries, so Go to can scroll to it. */
export const sectionAnchor = (sectionId: string) => `section-${sectionId}`;

/** What the deck's owner can do to its sections from the list. */
export interface SectionEditing {
  onRename: (section: Section) => void;
  onAddCard: (section: Section) => void;
  /** Deck settings, where sections are ordered and archived. */
  onManage: () => void;
  /** More than one section, so there is an order to change. */
  several: boolean;
  /** A drop of cards on a section, or on the cards without one. */
  onDropCards: (cardIds: string[], section: Section | null) => void;
}

export interface GlossaryProps {
  groups: DeckGroup[];
  sort: DeckSort;
  openId: string | null;
  onOpen: (id: string | null) => void;
  now: number;
  /** Where the learner is, when the deck opens its sections in order. */
  progress?: Sections["progress"] | undefined;
  /** Start a ready or locked section. */
  onStart?: ((section: Section) => void) | undefined;
  /** Review only one section's cards. */
  onReview?: ((section: Section) => void) | undefined;
  /** Present for the owner. */
  editing?: SectionEditing | undefined;
  /** Drag cards and sections. Only while the list shows every section, unfiltered. */
  movable?: boolean | undefined;
  /** Rows show a checkbox and a press selects instead of opening. */
  selection?:
    | { ids: ReadonlySet<string>; onToggle: (id: string, range: boolean) => void }
    | undefined;
}

// Module constants: new options each render make new sensors, and every row's drag listeners with them.
const MOUSE = { activationConstraint: { distance: 6 } };
// A long press, so a swipe still scrolls the deck on a phone.
const TOUCH = { activationConstraint: { delay: 250, tolerance: 8 } };

const GROUP = "group:";
const CARD = "card:";

/**
 * The words as a glossary: each row the state's mark, the term with its other forms lighter, and
 * the meaning, which drops under the term when the list is narrow. Text wraps because it is the
 * content, up to three lines of term and two of meaning; the open card holds the rest. Under the Section sort each section is a heading; a section that is
 * not open yet still lists its cards, quieter and marked with a lock, so the learner can read
 * what is coming.
 */
export function Glossary(props: GlossaryProps) {
  const { movable, editing } = props;
  if (!movable || !editing) return <GroupList {...props} />;
  return <MovableGlossary {...props} editing={editing} />;
}

function MovableGlossary(props: GlossaryProps & { editing: SectionEditing }) {
  const { t } = useLingui();
  const { groups, editing, selection } = props;
  const [activeId, setActiveId] = useState<string | null>(null);
  const dropped = useRef(false);

  const rows = useMemo(
    () => new Map(groups.flatMap((g) => g.rows).map((r) => [r.card.id, r])),
    [groups],
  );
  const sections = useMemo(
    () =>
      new Map(
        groups.flatMap((g) =>
          g.kind === "section" && g.section ? [[g.section.id, g.section]] : [],
        ),
      ),
    [groups],
  );

  const sensors = useSensors(useSensor(MouseSensor, MOUSE), useSensor(TouchSensor, TOUCH));

  // A card lands in whichever section the pointer is over, the whole block of it counting.
  const overSection: CollisionDetection = (args) => {
    const within = pointerWithin(args);
    return within.length > 0 ? within : rectIntersection(args);
  };

  const moving = (cardId: string) => (selection?.ids.has(cardId) ? [...selection.ids] : [cardId]);
  const place = (id: string) => {
    const sectionId = id.slice(GROUP.length);
    return sectionId ? (sections.get(sectionId)?.name ?? "") : t`No section`;
  };
  const term = (id: string) => rows.get(id.slice(CARD.length))?.card.term ?? "";

  // Spoken only, so the isolates come off again: they would reach the screen reader and nothing else.
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const name = term(String(active.id));
      return unisolate(t`Picked up ${{ name: isolate(name) }}.`);
    },
    onDragOver: ({ active, over }) => {
      if (!over) return undefined;
      const name = term(String(active.id));
      const where = place(String(over.id));
      return unisolate(t`${{ name: isolate(name) }} is over ${where}.`);
    },
    onDragEnd: ({ active, over }) => {
      const name = term(String(active.id));
      if (!over) return unisolate(t`${{ name: isolate(name) }} is back where it was.`);
      const where = place(String(over.id));
      return unisolate(t`Dropped ${{ name: isolate(name) }} at ${where}.`);
    },
    onDragCancel: ({ active }) => {
      const name = term(String(active.id));
      return unisolate(t`${{ name: isolate(name) }} is back where it was.`);
    },
  };

  const onDragStart = ({ active }: DragStartEvent) =>
    setActiveId(String(active.id).slice(CARD.length));

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    if (!over) return;
    dropped.current = true;
    window.setTimeout(() => {
      dropped.current = false;
    }, 0);
    const target = String(over.id).slice(GROUP.length);
    const cardIds = moving(String(active.id).slice(CARD.length)).filter(
      (cardId) => (rows.get(cardId)?.card.sectionId ?? "") !== target,
    );
    if (cardIds.length === 0) return;
    editing.onDropCards(cardIds, target ? (sections.get(target) ?? null) : null);
  };

  const activeRow = activeId ? rows.get(activeId) : undefined;
  const count = activeRow ? moving(activeRow.card.id).length : 0;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={overSection}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
      accessibility={{ announcements }}
    >
      <GroupList {...props} dropped={dropped} />
      {/* No drop animation: the card is already in its new place, so the copy just goes. */}
      <DragOverlay dropAnimation={null}>
        {activeRow ? (
          <div className="flex h-full w-full origin-left scale-[1.02] cursor-grabbing items-center gap-3 rounded-lg bg-plate px-4 edge-strong @xl/list:px-5">
            <StateIcon state={rowState(activeRow)} className="size-[15px] shrink-0" />
            <span
              className="min-w-0 truncate text-lg font-medium text-ink"
              lang={activeRow.card.language ?? undefined}
            >
              {splitForms(activeRow.card.term).word}
            </span>
            {activeRow.card.meaning && (
              <span className="min-w-0 flex-1 truncate text-md text-ink-secondary">
                <FieldText text={activeRow.card.meaning} />
              </span>
            )}
            {count > 1 && (
              <span className="ms-auto shrink-0 rounded-full bg-amber-tint px-2 text-sm font-medium tabular-nums text-amber-tint-ink">
                {count}
              </span>
            )}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function GroupList({
  groups,
  sort,
  openId,
  onOpen,
  now,
  progress,
  onStart,
  onReview,
  editing,
  movable,
  selection,
  dropped,
}: GlossaryProps & { dropped?: { current: boolean } | undefined }) {
  const { t, i18n } = useLingui();

  const heading = (group: DeckGroup): string | null => {
    switch (group.kind) {
      case "all":
        return null;
      case "section":
        return group.section?.name ?? t`No section`;
      case "due":
        return {
          now: t`Due now`,
          week: t`This week`,
          later: t`Later`,
          new: t`Not started`,
        }[group.bucket];
      case "day": {
        const days = Math.round((startOfDay(now) - group.day.getTime()) / DAY);
        if (days === 0) return t`Today`;
        if (days === 1) return t`Yesterday`;
        const sameYear = group.day.getFullYear() === new Date(now).getFullYear();
        return i18n.date(group.day, {
          day: "numeric",
          month: "long",
          ...(sameYear ? {} : { year: "numeric" }),
        });
      }
    }
  };

  return (
    <div className="@container/list grid">
      {groups.map((group) => {
        const label = heading(group);
        const section = group.kind === "section" ? group.section : null;
        const body = (
          <>
            {section?.status === "ready" && onStart && (
              <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-plate-nested px-4 py-3">
                <p className="min-w-0 flex-1 basis-48 text-base text-ink-secondary">
                  <Trans>
                    <span className="font-medium text-ink">{isolate(section.name)} is ready.</span>{" "}
                    Start it to review its cards.
                  </Trans>
                </p>
                <Button size="sm" onClick={() => onStart(section)}>
                  <Trans>Start {isolate(section.name)}</Trans>
                </Button>
              </div>
            )}
            {label && (
              <SectionHeading
                label={label}
                count={group.rows.length}
                section={section}
                here={!!progress && !!section && section.id === progress.currentId}
                onStart={onStart}
                onReview={onReview}
                editing={editing}
              />
            )}
            {group.rows.length === 0 ? (
              <p className="rounded-lg border border-dashed border-edge-strong px-5 py-4 text-base text-ink-muted">
                {movable ? (
                  <Trans>No cards yet. Drag cards here, or select cards and move them.</Trans>
                ) : (
                  <Trans>No cards yet.</Trans>
                )}
              </p>
            ) : (
              <ul
                className={clsx(
                  "edge divide-y divide-edge overflow-hidden rounded-lg bg-plate",
                  section && section.status !== "open" && "bg-plate/60",
                )}
              >
                {group.rows.map((row) => {
                  const rowProps: RowProps = {
                    row,
                    sort,
                    now,
                    open: row.card.id === openId,
                    onOpen,
                    waiting: !!section && section.status !== "open" && rowState(row) === "new",
                    selected: selection ? selection.ids.has(row.card.id) : undefined,
                    onToggle: selection?.onToggle,
                  };
                  return movable ? (
                    <DraggableRow key={row.card.id} {...rowProps} dropped={dropped} />
                  ) : (
                    <li key={row.card.id}>
                      <GlossaryRow {...rowProps} />
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        );
        if (group.kind === "section" && movable) {
          return (
            <DropGroup key={group.key} sectionId={section?.id ?? ""} label={label ?? ""}>
              {body}
            </DropGroup>
          );
        }
        return (
          <section key={group.key} className="grid" aria-label={label ?? undefined}>
            {body}
          </section>
        );
      })}
    </div>
  );
}

/** A section's cards, or the cards without one, as one place to drop a card. */
function DropGroup({
  sectionId,
  label,
  children,
}: {
  sectionId: string;
  label: string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver, active } = useDroppable({ id: `${GROUP}${sectionId}` });
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={clsx(
        "-mx-1 mb-1 grid rounded-xl px-1 pb-1 transition-[background-color] duration-150 ease-out motion-reduce:transition-none",
        !!active && isOver && "bg-plate-nested",
      )}
    >
      {children}
    </section>
  );
}

function SectionHeading({
  label,
  count,
  section,
  here,
  onStart,
  onReview,
  editing,
}: {
  label: string;
  count: number;
  section: Section | null;
  here: boolean;
  onStart?: ((section: Section) => void) | undefined;
  onReview?: ((section: Section) => void) | undefined;
  editing?: SectionEditing | undefined;
}) {
  const { t, i18n } = useLingui();
  const locked = !!section && section.status !== "open";
  const sectionName = section?.name ?? "";
  const handled: Record<SectionActionId, boolean> = {
    start_section: !!onStart,
    review: !!onReview,
    add_card: !!editing,
    // The web's section page brings these with docs/proposals/section-pages.md.
    select_cards: false,
    rename_section: !!editing,
    reorder_sections: !!editing,
    archive_section: false,
  };
  const actions = section
    ? sectionActions(section, { owner: !!editing, several: !!editing?.several })
        .map((group) => group.filter((id) => handled[id]))
        .filter((group) => group.length > 0)
    : [];
  const startable = actions.some((group) => group.includes("start_section"));
  const run: Record<SectionActionId, (section: Section) => void> = {
    start_section: (section) => onStart?.(section),
    review: (section) => onReview?.(section),
    add_card: (section) => editing?.onAddCard(section),
    select_cards: () => {},
    rename_section: (section) => editing?.onRename(section),
    reorder_sections: () => editing?.onManage(),
    archive_section: () => {},
  };
  // One control at the end keeps the menu on the title's first line, so Start anyway joins the menu when there is one.
  const menu = actions.flat().some((id) => id !== "start_section");
  return (
    <div className="flex min-h-11 items-start gap-2 px-1 pt-6 pb-2">
      <span className="flex h-8 shrink-0 items-center">
        {locked ? (
          <Lock className="size-4 text-ink-muted" aria-hidden="true" />
        ) : (
          section && <SectionRing known={section.known} total={section.total} />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 py-1">
        <h2
          id={section ? sectionAnchor(section.id) : undefined}
          tabIndex={section ? -1 : undefined}
          className={clsx(
            "min-w-0 scroll-mt-6 text-balance text-md font-medium [overflow-wrap:anywhere] focus-visible:outline-offset-4",
            locked ? "text-ink-secondary" : "text-ink",
          )}
        >
          {label}
          {locked && <span className="sr-only">{t`, not open yet`}</span>}
          {/* Read as "Lesson 14, 4" rather than "Lesson 144". */}
          <span className="sr-only">, </span>
          {/* Inline, so a title that wraps keeps its count after the last word. */}
          <span className="ms-2 whitespace-nowrap text-sm font-normal text-ink-muted">
            {i18n.number(count)}
          </span>
        </h2>
        {here && (
          // Green, not amber: it says where the learner is and asks for nothing.
          <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-success ps-1.5 pe-2.5 text-sm font-medium text-canvas">
            <MapPin className="size-3.5" aria-hidden="true" />
            <Trans>You are here</Trans>
          </span>
        )}
      </div>
      {section && startable && !menu && (
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0 text-ink-secondary"
          onClick={() => run.start_section(section)}
        >
          <Trans>Start anyway</Trans>
        </Button>
      )}
      {section && menu && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <IconButton
                size="sm"
                className="shrink-0"
                label={t`Options for ${{ sectionName: isolate(sectionName) }}`}
              >
                <MoreHorizontal />
              </IconButton>
            }
          />
          <DropdownMenuContent aria-label={t`Options for ${sectionName}`} align="end">
            {actions.map((group, i) => (
              <Fragment key={group[0]}>
                {i > 0 && <DropdownMenuSeparator />}
                {group.map((id) => (
                  <SectionAction key={id} id={id} section={section} run={run} />
                ))}
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

const SECTION_ACTION: Record<SectionActionId, { icon: ReactNode; label: ReactNode }> = {
  start_section: { icon: <LockOpen />, label: <Trans>Start anyway</Trans> },
  review: { icon: <Play />, label: <Trans>Review this section</Trans> },
  add_card: { icon: <Plus />, label: <Trans>Add card here</Trans> },
  select_cards: { icon: <ListChecks />, label: <Trans>Select cards</Trans> },
  rename_section: { icon: <PencilLine />, label: <Trans>Rename</Trans> },
  reorder_sections: { icon: <Settings2 />, label: <Trans>Arrange sections</Trans> },
  archive_section: { icon: <Archive />, label: <Trans>Archive section</Trans> },
};

/** One row of a section's menu, drawn from the list both apps share. */
function SectionAction({
  id,
  section,
  run,
}: {
  id: SectionActionId;
  section: Section;
  run: Record<SectionActionId, (section: Section) => void>;
}) {
  const { icon, label } = SECTION_ACTION[id];
  return (
    <DropdownMenuItem onClick={() => run[id](section)}>
      {icon}
      {label}
    </DropdownMenuItem>
  );
}

interface RowProps {
  row: DeckRow;
  sort: DeckSort;
  now: number;
  open: boolean;
  onOpen: (id: string | null) => void;
  /** In a section that is not open, and not started: it is not in review yet. */
  waiting: boolean;
  /** Undefined unless the list is selecting cards. */
  selected?: boolean | undefined;
  onToggle?: ((id: string, range: boolean) => void) | undefined;
}

// Memoised on plain props, so tapping, opening or dragging one card re-renders that row only.
const DraggableRow = memo(function DraggableRow({
  dropped,
  ...props
}: RowProps & { dropped?: { current: boolean } | undefined }) {
  const drag = useDraggable({ id: `${CARD}${props.row.card.id}` });
  const onClickCapture = useCallback(
    (e: React.MouseEvent) => {
      if (dropped?.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [dropped],
  );
  const buttonProps = useMemo(() => {
    // A card moves from the keyboard through selection and its menu, so Enter and Space still open it.
    const { onKeyDown: _keys, ...pointer } = drag.listeners ?? {};
    return { ...pointer, onClickCapture };
  }, [drag.listeners, onClickCapture]);
  return (
    <li
      ref={drag.setNodeRef}
      className={clsx("[-webkit-touch-callout:none]", drag.isDragging && "opacity-40")}
    >
      <GlossaryRow {...props} buttonProps={buttonProps} />
    </li>
  );
});

const GlossaryRow = memo(function GlossaryRow({
  row,
  sort,
  now,
  open,
  onOpen,
  waiting,
  selected,
  onToggle,
  buttonProps,
}: RowProps & { buttonProps?: ButtonHTMLAttributes<HTMLButtonElement> | undefined }) {
  const { t, i18n } = useLingui();
  const { card, state } = row;
  const { word, forms } = splitForms(card.term);
  const bucket = sort === "due" ? dueBucket(row, now) : null;
  const date =
    state && (bucket === "week" || bucket === "later")
      ? backLabel(i18n.locale, new Date(state.due).getTime(), now)
      : null;
  const key = rowState(row);
  const selecting = selected !== undefined;
  const columns =
    sort === "due"
      ? "grid-cols-[15px_minmax(0,1fr)_auto] @xl/list:grid-cols-[15px_minmax(0,1fr)_minmax(0,1.15fr)_8rem]"
      : "grid-cols-[15px_minmax(0,1fr)] @xl/list:grid-cols-[15px_minmax(0,1fr)_minmax(0,1.15fr)]";

  return (
    <button
      type="button"
      data-card-row={card.id}
      {...buttonProps}
      onClick={(e) => {
        if (selecting) onToggle?.(card.id, e.shiftKey);
        else onOpen(open ? null : card.id);
      }}
      aria-current={(!selecting && open) || undefined}
      aria-pressed={selected}
      className={clsx(
        "grid w-full items-start gap-x-3 gap-y-0.5 px-4 py-3 text-start transition-colors duration-150 focus-visible:outline-offset-[-2px] @xl/list:items-baseline @xl/list:gap-x-5 @xl/list:px-5",
        columns,
        selected || (open && !selecting) ? "bg-plate-hover" : "hoverable:hover:bg-plate-nested",
      )}
    >
      <span className="row-span-2 mt-[3px] self-start @xl/list:row-span-1">
        {selecting ? (
          // The same 15 px as the state's mark it stands in for, so choosing cards moves nothing.
          <span
            aria-hidden="true"
            className={clsx(
              "grid size-[15px] place-items-center rounded-[4px] border-[1.5px] transition-colors duration-150 ease-out motion-reduce:transition-none",
              selected ? "border-ink bg-ink text-canvas" : "border-edge-strong bg-plate",
            )}
          >
            {selected && <Check className="size-[11px]" strokeWidth={3} />}
          </span>
        ) : waiting ? (
          <Lock className="size-[15px] text-ink-faint" aria-hidden="true" />
        ) : (
          <StateIcon state={key} className="size-[15px]" />
        )}
        <span className="sr-only">
          {waiting ? t`Not in review yet` : i18n._(stateMarks[key].label)}
        </span>
        {card.important && <span className="sr-only">{t`Important`}</span>}
      </span>
      <span
        className={clsx(
          "hyphenate col-start-2 row-start-1 line-clamp-3 text-lg font-medium leading-snug [overflow-wrap:anywhere]",
          waiting ? "text-ink-secondary" : "text-ink",
        )}
        lang={card.language ?? undefined}
      >
        {/* A row without a reading keeps a reading's room, so every row in the deck is one height. */}
        <TermText card={{ ...card, term: word }} room />
        {forms && (
          <span className="font-normal text-ink-secondary">
            {" · "}
            {forms}
          </span>
        )}
        {card.important && (
          <Star
            className="ms-1.5 inline size-3.5 fill-current align-[-1px] text-amber-mark"
            aria-hidden="true"
          />
        )}
      </span>
      <span
        className={clsx(
          "hyphenate col-start-2 row-start-2 line-clamp-2 text-md leading-snug [overflow-wrap:anywhere] @xl/list:col-start-3 @xl/list:row-start-1",
          !card.meaning || waiting ? "text-ink-muted" : "text-ink-secondary",
        )}
      >
        {card.meaning ? <FieldText text={card.meaning} /> : <Trans>No meaning yet</Trans>}
      </span>
      {date && (
        <span className="col-start-3 row-start-1 whitespace-nowrap text-end text-sm text-ink-muted @xl/list:col-start-4">
          {date}
        </span>
      )}
    </button>
  );
});
