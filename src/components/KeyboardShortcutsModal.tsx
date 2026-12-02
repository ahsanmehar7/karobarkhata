import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { Language } from '../types';
import { getT } from '../i18n';

interface KeyboardShortcutsModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  label: string;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  open,
  lang,
  onClose,
}) => {
  if (!open) return null;

  const t = getT(lang);

  const navShortcuts: ShortcutRow[] = [
    { keys: ['Alt', '1'], label: t.nav.dashboard },
    { keys: ['Alt', '2'], label: t.nav.stock },
    { keys: ['Alt', '3'], label: t.nav.ledger },
    { keys: ['Alt', '4'], label: t.nav.contacts },
    { keys: ['Alt', '5'], label: t.nav.invoices },
    { keys: ['Alt', '6'], label: t.nav.backup },
  ];

  const actionShortcuts: ShortcutRow[] = [
    { keys: ['Alt', 'N'], label: t.largeScreen.shortcutNewInvoice },
    { keys: ['/'], label: t.largeScreen.shortcutSearch },
    { keys: ['Alt', 'B'], label: t.largeScreen.shortcutToggleSidebar },
    { keys: ['Alt', 'D'], label: t.largeScreen.shortcutToggleTheme },
    { keys: ['Alt', 'L'], label: t.largeScreen.shortcutToggleLang },
    { keys: ['?'], label: t.largeScreen.shortcutShowHelp },
    { keys: ['Esc'], label: t.largeScreen.shortcutCloseModal },
  ];

  const renderKeyCap = (key: string) => (
    <kbd
      key={key}
      className="font-num inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-lg bg-[#F4F6F4] dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0]"
    >
      {key}
    </kbd>
  );

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="keyboard-shortcuts-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] border border-[#E4E7E4] dark:border-[#25312C] shadow-xl p-6">
        <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#EEF0EE] dark:border-[#1F2925]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] flex items-center justify-center shrink-0">
              <Keyboard className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="keyboard-shortcuts-title"
                className="text-base sm:text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]"
              >
                {t.largeScreen.shortcutsTitle}
              </h2>
              <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5">
                {t.largeScreen.shortcutsSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-6">
          {/* Navigation Shortcuts */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#5A6660] dark:text-[#97A8A0] mb-3">
              {t.largeScreen.shortcutsNavSection}
            </h3>
            <div className="space-y-2.5">
              {navShortcuts.map((row) => (
                <div
                  key={row.keys.join('+')}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <span className="text-[#141A17] dark:text-[#EEF3F0] font-medium truncate">
                    {row.label}
                  </span>
                  <div className="flex items-center gap-1 shrink-0" dir="ltr">
                    {row.keys.map((k, idx) => (
                      <React.Fragment key={k}>
                        {idx > 0 && (
                          <span className="text-xs text-[#7A8680] dark:text-[#7E9088]">+</span>
                        )}
                        {renderKeyCap(k)}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Action Shortcuts */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#5A6660] dark:text-[#97A8A0] mb-3">
              {t.largeScreen.shortcutsActionsSection}
            </h3>
            <div className="space-y-2.5">
              {actionShortcuts.map((row) => (
                <div
                  key={row.keys.join('+')}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <span className="text-[#141A17] dark:text-[#EEF3F0] font-medium truncate">
                    {row.label}
                  </span>
                  <div className="flex items-center gap-1 shrink-0" dir="ltr">
                    {row.keys.map((k, idx) => (
                      <React.Fragment key={k}>
                        {idx > 0 && (
                          <span className="text-xs text-[#7A8680] dark:text-[#7E9088]">+</span>
                        )}
                        {renderKeyCap(k)}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
