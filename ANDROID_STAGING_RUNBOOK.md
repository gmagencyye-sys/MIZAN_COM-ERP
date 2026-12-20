# MIZAN ERP — Android Staging Build & Verification Runbook

This runbook documents how to build, install, and verify the **Android Staging APK** (`com.mizancom.erp`) against the live Staging backend (`https://mizan-backend-staging-production.up.railway.app`) and Firebase Staging project (`mizan-erp-staging`), while keeping all local/CI debug and release guards, `Room v8` isolation (`CON-11`), and `CON-13` zero-default-currency rules intact.

---

## 1. Prerequisites (Zero Secrets Committed to Git)

1. **Firebase Staging Project (`mizan-erp-staging`)**
   - In the Firebase Console for project `mizan-erp-staging`, ensure an Android app is registered with package name:
     ```
     com.mizancom.erp
     ```
   - Download the real `google-services.json` from Firebase Console and place it at:
     ```
     app/src/staging/google-services.json
     ```
   - **Reference template:** See `app/google-services.staging.example.json`.
   - `app/src/staging/google-services.json` is listed in `.gitignore` and must **never** be committed to Git.
   - Gradle enforces fail-closed guards on `:app:assembleStaging`: it aborts if `app/src/staging/google-services.json` (or `app/google-services.json`) is missing, contains `REPLACE_WITH_`, or contains the synthetic CI test project ID (`mizan-erp-ci-local-test`).

2. **Staging Backend URL (`HTTPS`-only)**
   - Default Staging endpoint compiled into `BuildConfig.MIZAN_DEFAULT_API_BASE_URL`:
     ```
     https://mizan-backend-staging-production.up.railway.app
     ```
   - Optionally override via Gradle property:
     ```bash
     -PMIZAN_STAGING_API_BASE_URL=https://your-staging-backend.example.com
     ```
   - Non-`https://` URLs are rejected **at both Gradle build time and runtime** (`MizanBackendEndpointResolver` + `MizanBackendRestClient(..., requireHttpsOnly = BuildConfig.MIZAN_STAGING_BUILD)`).

---

## 2. Build & Unit Test Commands

Run locally on a machine with JDK 21 and Android SDK configured:

```bash
# 1. Verify Debug CI build remains unaffected (uses synthetic debug CI template if no real config exists)
./gradlew :app:assembleDebug :app:testDebugUnitTest --console=plain

# 2. Run Staging unit tests
./gradlew :app:testStagingUnitTest --console=plain

# 3. Assemble Staging APK (requires real app/src/staging/google-services.json)
./gradlew :app:assembleStaging --console=plain
```

Output APK location:
```
app/build/outputs/apk/staging/app-staging.apk
```

With an explicit Staging URL override:
```bash
./gradlew :app:assembleStaging -PMIZAN_STAGING_API_BASE_URL=https://mizan-backend-staging-production.up.railway.app --console=plain
```

---

## 3. Architecture & Compliance Guarantees Preserved

- **ADR-023 Strict Mode Separation:**
  - `STANDALONE_LOCAL` / `LOCAL_COMMITTED` data in `Room v8` (`MizanDatabase`, frozen fingerprint `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`) remains strictly isolated on-device and is never auto-synced or auto-posted to Staging PostgreSQL (`TD-06`).
  - Cloud actions authenticate using fresh Firebase Auth RS256 Bearer ID tokens (`FirebaseRuntimeBearerTokenProvider.getIdToken`) and never persist tokens in `Room`, `DataStore`, or logs.
- **CON-13 Global Product Identity:**
  - Onboarding does **not** hardcode `USD`, `SAR`, VAT, or any country/legal entity; the user explicitly selects `PERSONAL`, `SMALL_BUSINESS`, or `ENTERPRISE` and their ISO-4217 currency.
- **Fail-Closed Redirect & Transport Security:**
  - `DefaultUrlConnectionTransport` sets `instanceFollowRedirects = false` so `Authorization: Bearer` credentials are never forwarded across HTTP redirects.
