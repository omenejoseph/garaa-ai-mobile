import React, { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { QuickCreateModals } from '@/components/quick-create-modals';

type QuickCreateContextValue = {
  openMenu: () => void;
};

const QuickCreateContext = createContext<QuickCreateContextValue | null>(null);

export function QuickCreateProvider({ children }: { children: ReactNode }) {
  const [pickerOpen, setPickerOpen] = useState(false);

  const openMenu = useCallback(() => setPickerOpen(true), []);
  const closePicker = useCallback(() => setPickerOpen(false), []);

  const value = useMemo(() => ({ openMenu }), [openMenu]);

  return (
    <QuickCreateContext.Provider value={value}>
      {children}
      <QuickCreateModals pickerOpen={pickerOpen} onClosePicker={closePicker} />
    </QuickCreateContext.Provider>
  );
}

export function useQuickCreate(): QuickCreateContextValue {
  const ctx = useContext(QuickCreateContext);
  if (!ctx) {
    throw new Error('useQuickCreate must be used within QuickCreateProvider');
  }
  return ctx;
}
