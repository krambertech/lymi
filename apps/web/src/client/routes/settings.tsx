import { useLingui } from "@lingui/react/macro";
import type { AppLanguage } from "@lymi/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AccountSection } from "../components/account-section";
import { AiServicesSection } from "../components/ai-services-section";
import { ApiKeysSection } from "../components/api-keys-section";
import { AppsSection } from "../components/apps-section";
import { ExportSheet } from "../components/export-sheet";
import { LearningEmailsChoice } from "../components/learning-emails-choice";
import { NotificationsSection } from "../components/notifications-section";
import { ReplayChoice } from "../components/replay-choice";
import { ReviewAmountSection } from "../components/review-amount-section";
import { ThisMacSection } from "../components/this-mac-section";
import { api, type Settings } from "../lib/api";
import { useDocumentTitle } from "../lib/document-title";
import { activate, pickLocale } from "../lib/i18n";
import { decksQuery, meQuery, settingsQuery } from "../lib/queries";
import { getTheme, setTheme, THEME_CHANGED, type ThemeChoice } from "../lib/theme";
import { SettingsView } from "../views/settings-view";

export const Route = createFileRoute("/settings")({
  component: SettingsRoute,
});

function SettingsRoute() {
  const { t } = useLingui();
  useDocumentTitle(t`Settings`);
  const me = useQuery(meQuery);
  const settings = useQuery(settingsQuery);
  // Only to say what a library file leaves out, so it loads with the rest of the screen.
  const decks = useQuery(decksQuery);
  const qc = useQueryClient();
  const language = useMutation({
    meta: { failure: "inline" },
    mutationFn: (appLanguage: AppLanguage) => api.updateSettings({ appLanguage }),
    // The interface switches on the tap and rolls back if the server refuses.
    onMutate: async (appLanguage) => {
      await qc.cancelQueries({ queryKey: settingsQuery.queryKey });
      const previous = qc.getQueryData<Settings>(settingsQuery.queryKey);
      const readAt = qc.getQueryState(settingsQuery.queryKey)?.dataUpdatedAt ?? Date.now();
      if (previous) {
        qc.setQueryData<Settings>(
          settingsQuery.queryKey,
          { ...previous, appLanguage, meaningLanguage: appLanguage },
          { updatedAt: readAt },
        );
      }
      activate(appLanguage);
      return { previous, readAt };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        qc.setQueryData(settingsQuery.queryKey, context.previous, { updatedAt: context.readAt });
      }
      activate(context?.previous?.appLanguage ?? pickLocale());
      void qc.invalidateQueries({ queryKey: settingsQuery.queryKey });
    },
    onSuccess: (value) => qc.setQueryData(settingsQuery.queryKey, value),
  });
  const [theme, setThemeState] = useState<ThemeChoice>(getTheme());
  // The command menu can switch the theme while Settings is open.
  useEffect(() => {
    const follow = () => setThemeState(getTheme());
    window.addEventListener(THEME_CHANGED, follow);
    return () => window.removeEventListener(THEME_CHANGED, follow);
  }, []);
  const [exporting, setExporting] = useState(false);
  return (
    <SettingsView
      me={me.data}
      // Null means never chosen: the browser pick that is already active.
      language={settings.isSuccess ? (settings.data.appLanguage ?? pickLocale()) : undefined}
      onLanguage={language.mutate}
      languageError={language.isError}
      account={<AccountSection name={me.data?.name} email={me.data?.email} />}
      onExportLibrary={() => setExporting(true)}
      deleteAccountLink={<Link to="/settings/delete-account" />}
      privacyChoices={<ReplayChoice />}
      importLink={(source, className, children) => (
        <Link to={`/import/${source}`} className={className}>
          {children}
        </Link>
      )}
      theme={theme}
      onTheme={(t) => {
        setTheme(t);
        setThemeState(t);
      }}
    >
      <ThisMacSection />
      <ReviewAmountSection />
      <NotificationsSection />
      <LearningEmailsChoice />
      <AiServicesSection />
      <AppsSection />
      <ApiKeysSection />
      <ExportSheet
        open={exporting}
        onOpenChange={setExporting}
        scope={{
          kind: "library",
          shared: decks.data?.filter((d) => d.role !== "owner").length,
        }}
      />
    </SettingsView>
  );
}
