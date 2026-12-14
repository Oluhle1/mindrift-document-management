# MindRift document management

[Open the browser demo](https://oluhle1.github.io/mindrift-document-management/)

## GitHub Pages

Publish main /docs. Select Admin, open Upload and try a sample invoice or credit note. Check fields and submit. Switch roles to Reviewer, Manager, then Finance and open Inbox each time. All roles use the same browser profile. Records and originals stay in IndexedDB until site data is cleared. Role switching simulates permissions and offers no authentication. Use synthetic files only. Sample buttons supply known text to the parser. Actual uploads use PDF.js and Tesseract. OCR and export libraries need internet access. Run node scripts/pages.mjs after editing local.js or ui.js and commit docs/index.html.

## Separate server edition

For password login, shared storage and server permissions deploy the Worker separately. It is independent of the Pages demo.

Use synthetic English ZAR documents. Use Node 24, npm and Bash. From the repository root run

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

