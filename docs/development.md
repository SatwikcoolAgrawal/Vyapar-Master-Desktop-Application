# Develop and release

[README](../README.md)

## Develop

You need Node 26.

```sh
npm install
npm run engine   # assistant engine, once
npm run dev      # app with live reload
npm test
node scripts/assistant-eval/run.mjs <model.gguf> tuning   # check how well a model understands questions
npm start        # build the pages, then run the app
npm run package  # installer for your system, in dist/
```

The app was called Vyapar Master up to version 1.2.0. `nsis.guid` and the `deb` options in `package.json` let the installers replace that version, and `electron/oldName.js` moves its ledger. Do not remove them.

Development runs use a separate `vanikkosh-dev` data folder, so they never open your real ledger.

To change the database, edit `models/schema.js`, run `npm run db:generate`, and commit the new files in `models/migrations`. The app applies them when it starts.

## Release

A release starts only when you start it. A merge to `main` publishes nothing. GitHub only builds the installers, to save build minutes, so test on your computer first.

1. In your branch, set the version:

   ```sh
   npm version minor --no-git-tag-version   # or patch, or major
   ```

2. Run the checks. The last command starts the packaged app and asks the assistant to prepare a bill. Its first run downloads 2.90 GB.

   ```sh
   npm run check
   npm run package
   npm run smoke -- --assistant .cache/model
   ```

3. Commit `package.json` and `package-lock.json`, and merge the pull request.
4. On GitHub, open Actions > Release > **Run workflow**, keep the branch on `main`, and run it.

The [Release workflow](../.github/workflows/release.yml) then builds the installers for Mac, Windows and Linux, creates the tag and publishes the release.

A release also has `latest.yml`, `latest-linux.yml` and a `.blockmap` file. Installed apps need them to update, so do not delete or rename any file of a release.

If a run fails for a temporary reason, use **Re-run failed jobs** in GitHub Actions. If the code needs a fix, merge the fix. The version is not used up, because nothing was published.

A version such as `1.2.0-beta.1` becomes a pre-release.

To try the installers before a release, untick **Publish the release** before you run the Release workflow. The installers are kept with that run for 7 days.

To publish in the Microsoft Store, see [store.md](store.md).

### Signing

The installers are unsigned until you add these secrets in GitHub, under Settings > Secrets and variables > Actions. Pull requests never get them. Add all the secrets of a system together. The prices below can change, so check the linked pages.

**macOS**: join the [Apple Developer Program](https://developer.apple.com/programs/enroll/), 99 US dollars a year. In India you enrol in the Apple Developer app. Create a **Developer ID Application** certificate and export it with its private key as a `.p12` file.

| Secret | Value |
| --- | --- |
| `CSC_LINK` | the `.p12` file as text, from `base64 -i certificate.p12` |
| `CSC_KEY_PASSWORD` | the password of the `.p12` file |
| `APPLE_ID` | the email of your Apple account |
| `APPLE_APP_SPECIFIC_PASSWORD` | an app-specific password from [account.apple.com](https://account.apple.com) |
| `APPLE_TEAM_ID` | the Team ID from your membership page |

**Windows**: buy an [IV code signing certificate](https://www.ssl.com/products/software-integrity/code-signing/iv/) from SSL.com, 129 US dollars a year, with [eSigner](https://www.ssl.com/guide/esigner-pricing-for-code-signing/) cloud signing, from 20 US dollars a month for 20 signings. One release uses about 5. Microsoft's own [Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) is cheaper but not open to sellers in India.

| Secret | Value |
| --- | --- |
| `ES_USERNAME` | your SSL.com username |
| `ES_PASSWORD` | your SSL.com password |
| `ES_CREDENTIAL_ID` | the credential ID of the certificate |
| `ES_TOTP_SECRET` | the secret shown with the eSigner QR code |
| `ES_PUBLISHER_NAME` | the name on the certificate, exactly as written after `CN=` |

Windows can still warn about a signed app until enough people have installed it.
