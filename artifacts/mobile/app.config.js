/**
 * Extends app.json with the AdMob native config. Kept here rather than in
 * app.json so the real AdMob app IDs come from the environment (.env or EAS
 * secrets); without them the build uses Google's sample app IDs, which only
 * ever serve test ads.
 */
const ATT_COPY =
  "House Money uses this to show you more relevant sponsored content and keep the app free.";

/**
 * Universal links. The app is iOS-only and has no web domain yet, so invites
 * use the custom scheme (sportdrip://join/CODE). When a domain is connected,
 * set APP_LINK_DOMAIN (e.g. "sportdrip.app") and serve
 * /.well-known/apple-app-site-association from it; associatedDomains is only
 * emitted then, because an applinks entitlement without the Associated Domains
 * capability on the App ID breaks signing.
 */
const APP_LINK_DOMAIN = process.env.APP_LINK_DOMAIN?.trim();

/**
 * Google sign-in (dev / store builds only; lib/socialAuth.ts). The iOS client
 * ID's reversed form is the URL scheme Google redirects back to.
 */
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
const GOOGLE_URL_SCHEME = GOOGLE_IOS_CLIENT_ID
  ? `com.googleusercontent.apps.${GOOGLE_IOS_CLIENT_ID.replace(/\.apps\.googleusercontent\.com$/, "")}`
  : null;

const EAS_PROJECT_ID =
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim() ||
  process.env.EAS_PROJECT_ID?.trim() ||
  null;

module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...(config.extra ?? {}),
    ...(EAS_PROJECT_ID || config.extra?.eas?.projectId
      ? { eas: { ...(config.extra?.eas ?? {}), projectId: EAS_PROJECT_ID || config.extra.eas.projectId } }
      : {}),
  },
  ios: {
    ...config.ios,
    ...(APP_LINK_DOMAIN ? { associatedDomains: [`applinks:${APP_LINK_DOMAIN}`] } : {}),
    usesAppleSignIn: true,
    ...(process.env.ENABLE_PUSH_ENTITLEMENT === "1" || process.env.ENABLE_APPLE_TARGETS === "1"
      ? {
          entitlements: {
            ...(config.ios?.entitlements ?? {}),
            ...(process.env.ENABLE_PUSH_ENTITLEMENT === "1"
              ? { "aps-environment": process.env.APS_ENVIRONMENT || "development" }
              : {}),
            ...(process.env.ENABLE_APPLE_TARGETS === "1"
              ? { "com.apple.security.application-groups": ["group.com.dmfeuerman.mobile"] }
              : {}),
          },
        }
      : {}),
    infoPlist: {
      ...(config.ios?.infoPlist ?? {}),
      GADNativeAdValidatorEnabled: false,
      ...(process.env.ENABLE_APPLE_TARGETS === "1" ? { NSSupportsLiveActivities: true } : {}),
    },
  },
  plugins: [
    ...(config.plugins ?? []),
    [
      "react-native-google-mobile-ads",
      {
        androidAppId: process.env.ADMOB_ANDROID_APP_ID || "ca-app-pub-3940256099942544~3347511713",
        iosAppId: process.env.ADMOB_IOS_APP_ID || "ca-app-pub-3940256099942544~1458002511",
        // Nothing is measured until consent has been gathered and initialize() runs.
        delayAppMeasurementInit: true,
        userTrackingUsageDescription: ATT_COPY,
        // Google's own network. Add each mediation partner's IDs here if you enable mediation.
        skAdNetworkItems: ["cstr6suwn9.skadnetwork"],
      },
    ],
    ["expo-tracking-transparency", { userTrackingPermission: ATT_COPY }],
    "./plugins/withOptimizedGL",
    // Live Activities + home-screen widget (targets/widgets). Needs @bacons/apple-targets
    // installed and a dev build; off by default so other builds are unaffected.
    ...(process.env.ENABLE_APPLE_TARGETS === "1" ? ["@bacons/apple-targets"] : []),
    "expo-apple-authentication",
    ...(GOOGLE_URL_SCHEME ? [["@react-native-google-signin/google-signin", { iosUrlScheme: GOOGLE_URL_SCHEME }]] : []),
  ],
});
