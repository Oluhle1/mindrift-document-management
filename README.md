# MindRift document management | Folio

[Live assessment](https://folio-payables-oj.oluhlemusic.chatgpt.site) · [GitHub Actions](https://github.com/Oluhle1/mindrift-document-management/actions)

GitHub Actions builds and tests every push using disposable accounts. The public Worker runs a separately published build from the repository. Changes require redeployment. The model scores positive invoices within the filtered selection, highlighting scores over 0.62 above the median with at least four samples. This is a review signal, not a fraud determination.

Assessment demo for synthetic English ZAR documents. Use Node 24, npm and Bash. From the repository root run

```sh
umask 077
node accounts.mjs > accounts.js 2> logins.txt
bash scripts/build.sh
node test.mjs logins.txt
npx wrangler@4 d1 migrations apply DB --local
npx wrangler@4 dev --local --local-protocol https
```

Open the HTTPS address Wrangler prints. Select a role and enter its generated password from logins.txt. Keep that file, accounts.js and dist private. Regenerating passwords requires rebuilding. For your own Cloudflare deployment create D1 and R2 resources, change wrangler.json to match, apply migrations with --remote and run npx wrangler@4 deploy. Never commit credentials.

## Walkthrough

Upload as Admin. Check the fields and enter positive gross and VAT even for credits. Submit, sign out, then use Inbox as Reviewer, Manager and Finance in order. Admin can substitute at stage three. Reject with a comment to send the record back to the uploader. Resubmission restarts review. Viewer can read submitted records and export filtered reports. Open a record for the original and activity log. Inbox counts refresh every 30 seconds.

## Design and tradeoffs

- worker/index.js handles PBKDF2 authentication, cookie sessions, permissions, file signatures and SHA-256, numbered transitions and signed integer cents. D1 holds records and their event arrays. R2 holds originals. A unique normalized number blocks formatting variants. Vendor and signed amount matches raise a warning.
- ui.js contains the browser client and server field parser. PDF.js reads text layers. Tesseract.js English LSTM OCR reads scans locally. Labels and patterns map text to fields. Reports use grouped sums, month comparisons and a locally trained 64-tree Isolation Forest for unusually large invoices. No generative insights model. No metered AI calls per document. Hosting, bandwidth and device compute still apply.
- scripts/build.sh joins generated password verifiers, Worker and UI. test.mjs uses in-memory SQLite, mock file storage and synthetic text. It does not exercise a browser or actual OCR.
- The main consistency challenge is concurrent decisions. A conditional revision update commits the transition and history together. A stale second request must reload.
- Demo limits include one shared account per role, first five PDF pages, browser CDN dependencies, simple date and currency parsing, and classification based on client-supplied text. File headers alone cannot ensure a valid document. Do not use confidential files. Reports load all accessible records. Rejected records remain in reports unless filtered out.
- Next week, re-parse and scan uploads server-side, add named accounts, benchmark extraction on varied layouts, add grounded AI summaries, and test concurrent approvals and browser exports.

## GitHub Pages

Publish main /docs in Settings → Pages. Run node scripts/pages.mjs after changing ui.js and commit docs/index.html. Only the static client is published. Authentication and file storage stay on the API server. Sign-in returns to the fixed Pages URL with a random code paired with a per-tab challenge. Sessions last up to one hour. Reloading requires signing in again. Use synthetic documents only. All projects on the same github.io origin must be trusted.
