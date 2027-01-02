import type { JSX } from 'preact';
import type { Page } from '../../core/types';
import type { DialogOptions } from '../Dialog';
import { SearchDialog } from '../SearchDialog';
import { HistoryDialog } from '../HistoryDialog';
import { SettingsDialog } from '../SettingsDialog';
import { CommandPalette, type PaletteCommand } from '../CommandPalette';
import { WebClipDialog } from '../WebClipDialog';
import { PublishDialog } from '../PublishDialog';
import { GitExportDialog } from '../GitExportDialog';
import { PluginGeneratorDialog } from '../PluginGeneratorDialog';
import { ToolsDialog, type ToolsTab } from '../ToolsDialog';
import { HelpDialog } from '../HelpDialog';
import { WhatsNewDialog } from '../WhatsNewDialog';
import { Dialog } from '../Dialog';
import { SyncConflictDialog } from '../SyncConflictDialog';
import type { SyncConflictAnswer, SyncConflictInfo } from '../../core/sync';
import type { TrashEntry } from '../../core/trash';
import type { Reminder } from '../../core/reminders';
import type { ToastKind } from '../../core/toasts';
import type { AppSettings } from '../../core/settings';
import type { FrecencyEntry } from '../../core/ranking';
import type { PluginInfo } from '../../core/plugins';
import type { Plugin2Info, PluginDuplicateReport } from '../../core/pluginLoader';
import type { FileChangeEvent } from '../../core/watcher';

export interface AppDialogsProps {
  pages: Page[];
  searchOpen: boolean;
  searchTag: string | undefined;
  frecency: Record<string, FrecencyEntry>;
  onSearchClose: () => void;
  onSearchOpen: (p: Page, blockId?: string) => void;
  onSearchCreate: (title: string) => void;
  onOpenPalette: () => void;
  historyOpen: boolean;
  fileName: string | undefined;
  currentMd: string;
  onHistoryClose: () => void;
  onRestoreSnapshot: (snap: import('../../core/snapshots').Snapshot) => void;
  settingsOpen: boolean;
  settings: AppSettings;
  onSettingsClose: () => void;
  onSettingsSave: (s: AppSettings) => void;
  onSync: (s: AppSettings) => Promise<string>;
  plugins: PluginInfo[];
  onTogglePlugin: (id: string, enabled: boolean) => void;
  plugins2: Plugin2Info[];
  plugins2Duplicates: PluginDuplicateReport | undefined;
  onTogglePlugin2: (id: string, enabled: boolean) => void;
  onReloadPlugins2: () => void;
  onRemovePlugin2: (id: string, dir: string) => void;
  plugins2Busy: boolean;
  watchLog: FileChangeEvent[];
  privacyPanel: JSX.Element;
  paletteOpen: boolean;
  paletteCommands: PaletteCommand[];
  onPaletteClose: () => void;
  webClipOpen: boolean;
  onWebClipClose: () => void;
  onImportClipped: (page: Page) => Promise<void>;
  publishOpen: boolean;
  onPublishClose: () => void;
  gitExportOpen: boolean;
  onGitExportClose: () => void;
  pluginGeneratorOpen: boolean;
  onPluginGeneratorClose: () => void;
  toolsOpen: boolean;
  toolsInitialTab: ToolsTab | undefined;
  onToolsClose: () => void;
  currentPage: Page | null;
  trashEntries: TrashEntry[];
  reminders: Reminder[];
  onTrashChange: (next: TrashEntry[]) => void;
  onRemindersChange: (next: Reminder[]) => void;
  onCreatePage: (page: Page) => Promise<Page>;
  onOpenPageById: (id: string) => void;
  notify: (text: string, kind?: ToastKind) => void;
  helpOpen: boolean;
  onHelpClose: () => void;
  whatsNew: { version: string; notes?: string } | null;
  onWhatsNewClose: () => void;
  dialogState: DialogOptions | null;
  onDialogClose: (value: string | null, input?: string) => void;
  syncConflict: {
    info: SyncConflictInfo;
    resolve: (answer: SyncConflictAnswer) => void;
  } | null;
  setSyncConflict: (
    value:
      | { info: SyncConflictInfo; resolve: (answer: SyncConflictAnswer) => void }
      | null
      | ((prev: { info: SyncConflictInfo; resolve: (answer: SyncConflictAnswer) => void } | null) => {
          info: SyncConflictInfo;
          resolve: (answer: SyncConflictAnswer) => void;
        } | null),
  ) => void;
}

/** Все модальные диалоги приложения (поиск, история, настройки, палитра, инструменты и др.). */
export function AppDialogs(props: AppDialogsProps): JSX.Element {
  const {
    pages,
    searchOpen,
    searchTag,
    frecency,
    historyOpen,
    fileName,
    currentMd,
    settingsOpen,
    settings,
    plugins,
    plugins2,
    plugins2Duplicates,
    onTogglePlugin,
    onTogglePlugin2,
    onReloadPlugins2,
    onRemovePlugin2,
    plugins2Busy,
    watchLog,
    privacyPanel,
    paletteOpen,
    paletteCommands,
    webClipOpen,
    publishOpen,
    gitExportOpen,
    toolsOpen,
    toolsInitialTab,
    currentPage,
    trashEntries,
    reminders,
    helpOpen,
    whatsNew,
    dialogState,
    syncConflict,
    setSyncConflict,
    notify,
  } = props;

  return (
    <>
      <SearchDialog
        pages={pages}
        open={searchOpen}
        initialTag={searchTag}
        frecency={frecency}
        onClose={props.onSearchClose}
        onOpen={props.onSearchOpen}
        onCreate={props.onSearchCreate}
        onOpenPalette={props.onOpenPalette}
      />
      <HistoryDialog
        open={historyOpen}
        fileName={fileName}
        currentMd={currentMd}
        onClose={props.onHistoryClose}
        onRestore={props.onRestoreSnapshot}
      />
      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onClose={props.onSettingsClose}
        onSave={props.onSettingsSave}
        onSync={props.onSync}
        plugins={plugins}
        onTogglePlugin={onTogglePlugin}
        plugins2={plugins2}
        plugins2Duplicates={plugins2Duplicates}
        onTogglePlugin2={onTogglePlugin2}
        onReloadPlugins2={onReloadPlugins2}
        onRemovePlugin2={onRemovePlugin2}
        plugins2Busy={plugins2Busy}
        watchLog={watchLog}
        privacyPanel={privacyPanel}
      />

      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={props.onPaletteClose}
      />

      <WebClipDialog
        open={webClipOpen}
        onClose={props.onWebClipClose}
        onImport={props.onImportClipped}
      />
      <PublishDialog open={publishOpen} pages={pages} onClose={props.onPublishClose} />
      <GitExportDialog open={gitExportOpen} pages={pages} onClose={props.onGitExportClose} />
      <PluginGeneratorDialog
        open={props.pluginGeneratorOpen}
        ai={settings.ai}
        onClose={props.onPluginGeneratorClose}
      />
      <ToolsDialog
        open={toolsOpen}
        initialTab={toolsInitialTab}
        onClose={props.onToolsClose}
        pages={pages}
        currentPage={currentPage}
        trash={trashEntries}
        reminders={reminders}
        onTrashChange={props.onTrashChange}
        onRemindersChange={props.onRemindersChange}
        onCreatePage={props.onCreatePage}
        onOpenPage={props.onOpenPageById}
        onToast={notify}
      />
      <HelpDialog open={helpOpen} onClose={props.onHelpClose} />
      <WhatsNewDialog
        open={!!whatsNew}
        version={whatsNew?.version ?? ''}
        notes={whatsNew?.notes}
        onClose={props.onWhatsNewClose}
      />

      <Dialog open={dialogState !== null} options={dialogState} onClose={props.onDialogClose} />

      <SyncConflictDialog
        open={syncConflict !== null}
        info={syncConflict?.info ?? null}
        onResolve={(decision) => {
          const pending = syncConflict;
          setSyncConflict(null);
          pending?.resolve(decision);
        }}
        onCancel={() => {
          const pending = syncConflict;
          setSyncConflict(null);
          pending?.resolve('local');
        }}
      />
    </>
  );
}
