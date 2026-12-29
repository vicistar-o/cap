import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./context/AuthContext";
import { ConfigProvider } from "./context/ConfigContext";
import { initAppUpdater } from "./lib/appUpdater";
import { captureReferralFromSearch } from "./lib/referral";
import "./index.css";

initAppUpdater();
// Capture ?ref= synchronously before initial render so Layout/HomePage see it on Render 1
if (typeof window !== "undefined" && window.location.search) {
  captureReferralFromSearch(window.location.search);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ConfigProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ConfigProvider>
    </BrowserRouter>
  </StrictMode>,
);
