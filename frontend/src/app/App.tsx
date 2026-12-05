import { Route, Routes } from "react-router";
import { AppLayout } from "../presentation/layout/AppLayout";
import { OverviewPage } from "../presentation/pages/OverviewPage";
import { CommodityPricesPage } from "../presentation/pages/CommodityPricesPage";
import { IndicatorsPage } from "../presentation/pages/IndicatorsPage";
import { ComparePage } from "../presentation/pages/ComparePage";
import { AssistantPage } from "../presentation/pages/AssistantPage";
import { AboutPage } from "../presentation/pages/AboutPage";

export function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<OverviewPage />} />
        <Route path="prices" element={<CommodityPricesPage />} />
        <Route path="indicators" element={<IndicatorsPage />} />
        <Route path="compare" element={<ComparePage />} />
        <Route path="assistant" element={<AssistantPage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="*" element={<OverviewPage />} />
      </Route>
    </Routes>
  );
}
