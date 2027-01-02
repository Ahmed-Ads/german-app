# Service Worker Upgrade Test Fixtures

This directory contains static, committed fixtures used exclusively by `tests/sw_upgrade.spec.js` to verify real live upgrades from a legacy Service Worker build to the current production build without relying on git history or deep checkouts in CI.

## Files & Provenance

1. **`old_sw.js`**
   - **Source Commit:** `bf625e4` (`bf625e4test(behavioral): add Chrome E2E tests...`, parent of `0f4b571`)
   - **Extraction Command:** `git show bf625e4:sw.js > tests/fixtures/sw_upgrade/old_sw.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v3';`
   - **Purpose:** Represents the legacy Service Worker declaring cache v3 to test cache purging, updatefound handling, and activation of current build.

2. **`old_fonts.css`**
   - **Source Commit:** `333ed38` (`333ed38feat(phase1): unified storage layer...`, parent of `4f1f580`)
   - **Extraction Command:** `git show 333ed38:fonts/fonts.css > tests/fixtures/sw_upgrade/old_fonts.css`
   - **Key Signature:** Contains broken relative font URLs: `url(./fonts/font_1.woff2)`
   - **Purpose:** Represents the legacy CSS with faulty relative font paths to verify that upgrading to the current build updates CSS and resolves 404s.

3. **`old_sw_v39.js`**
   - **Source Commit:** `8fdebcd` (Stage 3: storage port, frozen key registry, read-through degraded mode (SW cache v39))
   - **Extraction Command:** `git show 8fdebcd:sw.js > tests/fixtures/sw_upgrade/old_sw_v39.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v39';`
   - **Purpose:** Represents the v39 Service Worker used by the v39 -> current upgrade scenario in `tests/sw_upgrade.spec.js`.

4. **`old_sw_v40.js`**
   - **Source Commit:** `ab02caa` (Stage 4b base: security hardening 2, normalized HTML cache keys, SW cache v40)
   - **Extraction Command:** `git show ab02caa:sw.js > tests/fixtures/sw_upgrade/old_sw_v40.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v40';`
   - **Purpose:** Represents the genuine v40 Service Worker used by the v40 -> current upgrade scenario in `tests/sw_upgrade.spec.js`.

5. **`old_sw_v41.js`**
   - **Source Commit:** `d105c22` (main before Stage 4c, SW cache v41)
   - **Extraction Command:** `git show d105c22:sw.js > tests/fixtures/sw_upgrade/old_sw_v41.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v41';`
   - **Purpose:** Represents the genuine v41 Service Worker used by the v41 -> current upgrade scenario.

6. **`old_sw_v42.js`**
   - **Source Commit:** `a17b42c` (Stage 4c complete, SW cache v42)
   - **Extraction Command:** `git show a17b42c:sw.js > tests/fixtures/sw_upgrade/old_sw_v42.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v42';`
   - **Purpose:** Represents the genuine v42 Service Worker used by the v42 -> current upgrade scenario.

7. **`old_sw_v43.js`**
   - **Source Commit:** `a701dab` (Stage 4d complete, SW cache v43)
   - **Extraction Command:** `git show a701dab:sw.js > tests/fixtures/sw_upgrade/old_sw_v43.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v43';`
   - **Purpose:** Represents the genuine v43 Service Worker used by the v43 -> v44 upgrade scenario.

8. **`old_sw_v44.js`**
   - **Source Commit:** `0d350d2` (Stage 4e-1 complete, SW cache v44)
   - **Extraction Command:** `git show 0d350d2:sw.js > tests/fixtures/sw_upgrade/old_sw_v44.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v44';`
   - **Purpose:** Represents the genuine v44 Service Worker used by the v44 -> v45 upgrade scenario.

9. **`old_sw_v45.js`**
   - **Source Commit:** `a75d0a0` (Stage 4e-2 complete, SW cache v45)
   - **Extraction Command:** `git show a75d0a0:sw.js > tests/fixtures/sw_upgrade/old_sw_v45.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v45';`
   - **Purpose:** Represents the genuine v45 Service Worker used by the v45 -> current build upgrade scenario.

10. **`old_sw_v46.js`**
   - **Source Commit:** `ec6e8c0` (Stage 4g-1 complete: golden session traces, SW cache v46)
   - **Extraction Command:** `git show ec6e8c0:sw.js > tests/fixtures/sw_upgrade/old_sw_v46.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v46';`
   - **Purpose:** Represents the genuine v46 Service Worker used by the v46 -> current build upgrade scenario.

11. **`old_sw_v47.js`**
   - **Source Commit:** `88f0b88` (Stage 4g-2 complete: session engine module, review summary and pure session state reducers, SW cache v47)
   - **Extraction Command:** `git show 88f0b88:sw.js > tests/fixtures/sw_upgrade/old_sw_v47.js`
   - **Key Signature:** Declares `const CACHE_NAME = 'deutsch-lernen-v47';`
   - **Purpose:** Represents the genuine v47 Service Worker used by the v47 -> v48 upgrade scenario.
