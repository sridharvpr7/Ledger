# EXPENSA Brand & Android Asset Guide

Place the master transparent logo image at:
`public/brand/expensa-logo.webp`

This master image is used directly by:
- Web UI (`ExpensaLogo` component in `src/components/ui/Logo.tsx`)
- Startup Splash (`src/components/ui/StartupSplash.tsx`)
- PWA Manifest (`public/manifest.webmanifest`)
- Browser Favicon & Apple Touch Icon (`index.html`)
- Web Push Notifications (`public/sw.js`)

## Android / TWA / Capacitor Derived Assets
To generate Android launcher, adaptive foreground, splash, and notification icons from `public/brand/expensa-logo.webp` without distorting proportions:

- `mipmap-mdpi`: 48×48 (`ic_launcher.png`), 108×108 (`ic_launcher_foreground.png`)
- `mipmap-hdpi`: 72×72 (`ic_launcher.png`), 162×162 (`ic_launcher_foreground.png`)
- `mipmap-xhdpi`: 96×96 (`ic_launcher.png`), 216×216 (`ic_launcher_foreground.png`)
- `mipmap-xxhdpi`: 144×144 (`ic_launcher.png`), 324×324 (`ic_launcher_foreground.png`)
- `mipmap-xxxhdpi`: 192×192 (`ic_launcher.png`), 432×432 (`ic_launcher_foreground.png`)
- Adaptive background color (`res/values/ic_launcher_background.xml`): `#0B0D15`
- Splash screen (`drawable/splash_screen.xml`): `#06070C` background with centered `expensa_logo`
- Notification small icon (`drawable/ic_stat_expensa.png`): 24×24dp monochrome white silhouette
