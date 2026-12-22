import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.ammarografija.kucnibudzet",   // must match the Bundle ID in App Store Connect
  appName: "Kućni budžet",
  webDir: "out",
  ios: {
    contentInset: "never",
    backgroundColor: "#000000",
    scheme: "Kucni budzet",
  },
  plugins: {
    LocalNotifications: { presentationOptions: ["banner", "sound"] },
  },
};

export default config;
