import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import HelpCenter from "@/components/help/HelpCenter";
import { I18nProvider, isAppLocale } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";
import { TooltipProvider } from "@/components/ui/tooltip";

const lang = new URLSearchParams(window.location.search).get("lang");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider initialLocale={isAppLocale(lang) ? lang : undefined}>
      <ThemeProvider>
        <TooltipProvider delayDuration={300}>
          <HelpCenter />
        </TooltipProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);
