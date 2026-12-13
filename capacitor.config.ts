import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "id.ludotouring.app",
  appName: "Ludo Touring",
  webDir: "capacitor-web",
  server: {
    url: "https://ludo-touring.vercel.app",
    cleartext: false,
    errorPath: "index.html",
    allowNavigation: ["ludo-touring.vercel.app", "*.vercel.app"],
  },
  android: {
    backgroundColor: "#09090B",
    allowMixedContent: false,
  },
};

export default config;
