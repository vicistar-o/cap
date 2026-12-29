import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./context/AuthContext";
import { ConfigProvider } from "./context/ConfigContext";
import { attemptAndroidChromeBreakout, renderBreakoutBridgeScreen } from "./lib/androidBreakout";
import { initAppUpdater } from "./lib/appUpdater";
import { captureMetaAttributionFromUrl } from "./lib/metaAttribution";
import { initMetaPixel } from "./lib/metaPixel";
import { captureReferralFromSearch } from "./lib/referral";
import "./index.css";

// STEP 1: Capture referral code & Meta attribution (fbclid, _fbc, utm_*) synchronously
// BEFORE Android Chrome breakout, React mount, or Meta Pixel initialization.
if (typeof window !== "undefined" && window.location.search) {
  captureReferralFromSearch(window.location.search);
  captureMetaAttributionFromUrl(window.location.search);
}

// STEP 2: Android Meta In-App Browser -> native Chrome breakout.
// Preserves all URL params (fbclid, ref, utm_*, step) and prevents WebView RAM kills during payment app switches.
if (attemptAndroidChromeBreakout()) {
  const root = document.getElementById("root");
  if (root) {
    renderBreakoutBridgeScreen(root);
  }
} else {
  // STEP 3: Normal browser lifecycle (Chrome / iOS / Desktop)
  initAppUpdater();
  initMetaPixel();

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <ConfigProvider>
            <App />
          </ConfigProvider>
        </AuthProvider>
      </BrowserRouter>
    </StrictMode>,
  );
}
