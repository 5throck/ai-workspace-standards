import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import ko from "../../locales/ko.json";
import { SourceTooltip } from "../../components/SourceTooltip.tsx";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("root element not found");
createRoot(rootElement).render(
  <NextIntlClientProvider locale="ko" messages={ko}>
    <table>
      <tbody>
        <tr>
          <td>
            <SourceTooltip mobileTouchTarget provenance={{ source: "first source" }}>
              8.5%
            </SourceTooltip>
          </td>
          <td>
            <button
              type="button"
              id="neighbor"
              onClick={(e) => {
                e.currentTarget.dataset.clicked = "yes";
              }}
            >
              neighbor
            </button>
          </td>
        </tr>
        <tr>
          <td>
            <SourceTooltip mobileTouchTarget provenance={{ source: "second source" }}>
              123456789.123%
            </SourceTooltip>
          </td>
          <td>adjacent</td>
        </tr>
        <tr>
          <td>
            <SourceTooltip mobileTouchTarget provenance={{}}>
              bare figure
            </SourceTooltip>
          </td>
          <td>
            <SourceTooltip provenance={{ source: "other context" }}>unmodified</SourceTooltip>
          </td>
        </tr>
      </tbody>
    </table>
  </NextIntlClientProvider>,
);
