import { useState } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import ko from "../../locales/ko.json";
import { GlossaryTerm } from "../../components/GlossaryTerm.tsx";
import { SourceTooltip } from "../../components/SourceTooltip.tsx";
import { RowMenu } from "../../components/crud.tsx";
import { useModalFocus } from "../../lib/use-modal-focus.ts";

function Dialog({ close }: { close: () => void }) {
  const { panelRef, onKeyDown } = useModalFocus(close);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: fixture modal-backdrop; Esc/Tab are handled by useModalFocus
    <div className="modal-backdrop" onKeyDown={onKeyDown}>
      <div className="modal-panel" ref={panelRef}>
        <button type="button" onClick={close}>
          close dialog
        </button>
        <div style={{ height: 2000 }} />
      </div>
    </div>
  );
}

function App() {
  const [dialog, setDialog] = useState(false);
  return (
    <NextIntlClientProvider locale="ko" messages={ko}>
      <div style={{ height: 2200, paddingTop: 40, paddingInline: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <GlossaryTerm term="test">left</GlossaryTerm>
          <GlossaryTerm term="test">right</GlossaryTerm>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 60 }}>
          <SourceTooltip provenance={{ source: "test source" }}>source-left</SourceTooltip>
          <SourceTooltip provenance={{ source: "test source" }}>source-right</SourceTooltip>
        </div>
        <button type="button" id="outside">
          outside
        </button>
        <button type="button" onClick={() => setDialog(true)}>
          open dialog
        </button>
        {dialog && <Dialog close={() => setDialog(false)} />}
        <RowMenu
          label="row"
          items={Array.from({ length: 20 }, (_, i) => ({ key: String(i), label: `Item ${i}`, onSelect: () => {} }))}
        />
      </div>
    </NextIntlClientProvider>
  );
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("root element not found");
createRoot(rootElement).render(<App />);
