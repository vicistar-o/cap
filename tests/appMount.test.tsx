import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import App from "../src/client/App";
import { AuthProvider } from "../src/client/context/AuthContext";
import { ConfigProvider } from "../src/client/context/ConfigContext";

describe("App Provider Order & Public Route Render Smoke Tests", () => {
  it("wraps ConfigProvider inside AuthProvider in src/client/main.tsx", () => {
    const entrySource = readFileSync(resolve("src/client/main.tsx"), "utf8");
    const authOpenIdx = entrySource.indexOf("<AuthProvider>");
    const configOpenIdx = entrySource.indexOf("<ConfigProvider>");
    expect(authOpenIdx).toBeGreaterThan(-1);
    expect(configOpenIdx).toBeGreaterThan(-1);
    expect(authOpenIdx).toBeLessThan(configOpenIdx);
  });

  it("renders all public routes cleanly without provider-order or mount crashes", () => {
    const routes = [
      "/",
      "/transparency",
      "/directory",
      "/join",
      "/login",
      "/forgot-password",
      "/privacy",
      "/terms",
      "/not-a-real-route",
    ];

    for (const route of routes) {
      const html = renderToStaticMarkup(
        <MemoryRouter initialEntries={[route]}>
          <AuthProvider>
            <ConfigProvider>
              <App />
            </ConfigProvider>
          </AuthProvider>
        </MemoryRouter>,
      );
      expect(html.length).toBeGreaterThan(100);
    }
  });
});
