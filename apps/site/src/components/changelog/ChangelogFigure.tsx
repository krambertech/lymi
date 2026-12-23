import { type ComponentType, lazy, Suspense } from "react";
import type { ChangelogFigureName } from "../../lib/changelog-figures";
import { AssistantChat } from "../landing/AssistantChat";
import { EnrichDemo } from "../landing/EnrichDemo";
import { ImportDemo } from "../landing/ImportDemo";
import { JoinLinkDemo } from "../landing/JoinLinkDemo";
import { LibraryDemo } from "../landing/LibraryDemo";
import { ReviewDemo } from "../landing/ReviewDemo";
import { SeriesDemo } from "../landing/SeriesDemo";
import { Localized } from "../Localized";
import { ActivityFigure } from "./ActivityFigure";
import { AndroidFigure } from "./AndroidFigure";
import { ArticleFigure } from "./ArticleFigure";
import { BreakFigure } from "./BreakFigure";
import { CantoneseTamilFigure } from "./CantoneseTamilFigure";
import { CommandMenuFigure } from "./CommandMenuFigure";
import { DeckAiFigure } from "./DeckAiFigure";
import { DeleteAccountFigure } from "./DeleteAccountFigure";
import { EuropeFigure } from "./EuropeFigure";
import { ExampleFigure } from "./ExampleFigure";
import { FilterFieldsFigure } from "./FilterFieldsFigure";
import { FuriganaFigure } from "./FuriganaFigure";
import { HighlightCardFigure } from "./HighlightCardFigure";
import { HintPictureFigure } from "./HintPictureFigure";
import { HookFigure } from "./HookFigure";
import { ImportantFigure } from "./ImportantFigure";
import { ImportSourcesFigure } from "./ImportSourcesFigure";
import { IPhoneFigure } from "./IPhoneFigure";
import { JapaneseCardFigure } from "./JapaneseCardFigure";
import { MacBookFigure } from "./MacFigure";
import { PinyinFigure } from "./PinyinFigure";
import { PitchAccentFigure } from "./PitchAccentFigure";
import { RestDaysFigure } from "./RestDaysFigure";
import { ReviewAmountFigure } from "./ReviewAmountFigure";
import { ReviewChosenFigure } from "./ReviewChosenFigure";
import { SignInAppleFigure } from "./SignInAppleFigure";
import { SmartAddFigure } from "./SmartAddFigure";
import { TagsFigure } from "./TagsFigure";
import { TranscriptFigure } from "./TranscriptFigure";
import { VoicesFigure } from "./VoicesFigure";
import { WelcomeFigure } from "./WelcomeFigure";

const FormulasFigureWithKatexLoadedOnlyHere = lazy(() =>
  import("./FormulasFigure").then((module) => ({
    default: module.FormulasFigureOfThreeCardsFanningOut,
  })),
);

const FIGURES: Record<ChangelogFigureName, ComponentType> = {
  review: ReviewDemo,
  enrich: EnrichDemo,
  import: ImportDemo,
  library: LibraryDemo,
  series: SeriesDemo,
  "join-link": JoinLinkDemo,
  assistant: AssistantChat,
  welcome: WelcomeFigure,
  voices: VoicesFigure,
  activity: ActivityFigure,
  "hook-peek": () => <HookFigure variant="peek" />,
  "hook-write": () => <HookFigure variant="write" />,
  "rest-days": RestDaysFigure,
  "deck-ai": DeckAiFigure,
  important: ImportantFigure,
  tags: TagsFigure,
  "import-sources": ImportSourcesFigure,
  "delete-account": DeleteAccountFigure,
  "smart-add": SmartAddFigure,
  "review-chosen": ReviewChosenFigure,
  furigana: FuriganaFigure,
  "sign-in-apple": SignInAppleFigure,
  "command-menu": CommandMenuFigure,
  "japanese-card": JapaneseCardFigure,
  pinyin: PinyinFigure,
  "filter-fields": FilterFieldsFigure,
  "highlight-card": HighlightCardFigure,
  "cantonese-tamil": CantoneseTamilFigure,
  example: ExampleFigure,
  mac: MacBookFigure,
  "pitch-accent": PitchAccentFigure,
  iphone: IPhoneFigure,
  android: AndroidFigure,
  formulas: FormulasFigureWithKatexLoadedOnlyHere,
  "hint-picture": HintPictureFigure,
  "plan-a-break": BreakFigure,
  article: ArticleFigure,
  europe: EuropeFigure,
  transcript: TranscriptFigure,
  "review-amount": ReviewAmountFigure,
};

interface Props {
  figure: ChangelogFigureName;
  locale: string;
}

/** A landing demo or a drawing shown in an update, in the page's language. */
export default function ChangelogFigure({ figure, locale }: Props) {
  const Figure = FIGURES[figure];
  return (
    <Localized locale={locale}>
      <Suspense>
        <Figure />
      </Suspense>
    </Localized>
  );
}
