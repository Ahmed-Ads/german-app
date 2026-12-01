# Third-Party Notices and Licenses

This project vendors or self-hosts the following third-party open-source components.

---

## 1. Self-Hosted Web Fonts (`fonts/`)

The application self-hosts web fonts to enable complete offline functionality without external CDN dependencies.

### IBM Plex Sans Arabic Font Family
- **Component**: IBM Plex Sans Arabic (`400`, `500`, `600`, `700`)
- **Files**: `fonts/plex-arabic-400.woff2` … `fonts/plex-arabic-700.woff2`, `fonts/fonts.css`
- **License Identifier**: SIL Open Font License 1.1 (OFL-1.1)
- **Upstream Source**: https://github.com/IBM/plex
- **Full License Text**: `fonts/OFL-IBM-Plex.txt`

### IBM Plex Sans Font Family
- **Component**: IBM Plex Sans (`400`, `500`, `600`) — Latin + Latin-Extended subsets
- **Files**: `fonts/plex-latin-400.woff2` … `fonts/plex-latin-600.woff2`, `fonts/plex-latin-ext-400.woff2` … `fonts/plex-latin-ext-600.woff2`, `fonts/fonts.css`
- **License Identifier**: SIL Open Font License 1.1 (OFL-1.1)
- **Upstream Source**: https://github.com/IBM/plex
- **Full License Text**: `fonts/OFL-IBM-Plex.txt`

---

## 2. Bundled Firebase JavaScript SDK (`vendor/firebase-sync.bundle.js`)

The application bundles Firebase Auth and Firestore for optional cloud sync.

- **Component**: Firebase JS SDK (`firebase/app`, `firebase/auth`, `firebase/firestore`)
- **File**: `vendor/firebase-sync.bundle.js`
- **Version**: 12.19.0 (as specified in `package.json` and `package-lock.json`)
- **License Identifier**: Apache-2.0
- **Upstream Source**: https://github.com/firebase/firebase-js-sdk
- **Full License Text**: full license text: to be added by the owner from the upstream source
