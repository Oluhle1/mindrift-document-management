# MindRift document management

[Open the assessment site](https://mindrift-dms-oluhle.pages.dev/) · [Download source ZIP](https://github.com/Oluhle1/mindrift-document-management/archive/refs/heads/main.zip) · [Test runs](https://github.com/Oluhle1/mindrift-document-management/actions)

The standalone Cloudflare Pages site serves the interface and API through a Worker. Use the five test accounts supplied privately. Use synthetic documents only.

## Role workspaces

| Account | Home | Access |
| --- | --- | --- |
| Admin | Document intake | Upload and submit, correct returned files, track submitted items, export reports and cover final approval |
| Reviewer | Invoice review | Compare the original and extracted fields, inspect duplicate warnings, approve or reject step 1 and revisit prior decisions |
| Manager | Manager approval | Check spending and the reviewer’s decision, approve or reject step 2 and revisit prior decisions |
| Finance | Final approval | Check signed gross and VAT, approve or reject step 3, view approved items and report on final-stage and approved documents |
| Viewer | Read-only register | Inspect submitted documents and activity and export reports without modifying records |

Only Admin can start new uploads. Previous uploaders retain access to their own documents and corrections. The Worker checks access to both records and original files.

## Walkthrough

- Admin uploads a PDF, PNG or JPEG up to 5 MiB. Review vendor, date, number, gross and VAT. Enter positive amounts even for credits. Rejected documents return to the uploader with the reason.
- Reviewer, Manager and Finance approve in order through Inbox. That is exactly three stages. Admin may perform the final stage instead of Finance. The API checks the session, stage, actor history, revision and rejection comment. Resubmission restarts at Reviewer. Submitting or approving notifies the next approver in the app, and the inbox count polls every 30 seconds. Open a document for its original file and the audit trail, which records who acted, when, and their comment.
- Viewer can read submitted items and export filtered reports. Reports include every submitted status by default. Choose Approved to show final spend. Filter by date, vendor, status and signed amount, then export PDF or Excel. Dates are inclusive, amounts are signed ZAR and credits subtract both gross and VAT. AI insights show the month-to-month trend, isolation-forest anomalies and the highest net vendor.
- A SHA-256 digest detects identical files. Invoice numbers match existing records after ignoring spaces, dashes and capitals, and a match is rejected. The same vendor and amount is only a warning. A conditional update keeps the approval and audit entry together when two requests compete.

### Upload checks

Admin → Upload accepts one PDF, PNG or JPEG up to 5 MiB (5,242,880 bytes). The server checks the extension, declared type, file markers, document heading, reference or date and total before storing the original or creating a draft. A reference to an invoice on a statement, receipt or purchase order is insufficient. A valid invoice may include an order reference below its title. If the PDF model is unavailable only independently validated text can proceed. Image uploads need a readable matching title from the model. Unclear layouts can be rejected. A scanned PDF is read from its embedded page image. A clear PNG or JPEG also works. These checks classify documents, not their authenticity.

### Review and correct extraction

On upload, review vendor, document number, issue date, gross including VAT and VAT amount against the downloadable original. Enter both amounts as positive values. Missing tax must be checked manually. Enter zero only for a confirmed zero-tax document. Amounts use integer cents and numeric dates use day/month/year or ISO order. An invoice total takes precedence over an outstanding balance. Credit notes use their own reference.

Open Original extraction to compare initially read fields with saved values. The first submission preserves that snapshot for subsequent review and corrections. Older submitted documents without a snapshot cannot reconstruct their original extraction. Model output is validated, with field-level text fallback on searchable PDFs. An extraction is a suggestion and still requires verification.

## Tech stack

- Cloudflare Workers serves the website and the API.
- Cloudflare D1 stores sessions, documents, revisions and the audit history.
- Cloudflare R2 stores the original PDF, PNG and JPEG files.
- Workers AI reads uploaded documents.
- The interface is vanilla JavaScript. PDF and Excel exports load their libraries in the browser.
- Node.js 24 builds the Worker, runs the tests and publishes with Wrangler.
- GitHub Pages hosts only the role-switching demo.

## Implementation

| Path | Purpose |
| --- | --- |
| worker/index.js | Session cookies, access checks, file checks, model request, workflow and storage |
| drizzle/0000.sql | Sessions, document revisions, unique numbers, history and throttling |
| ui.js | Forms, extraction fallback, client filters, PDF and Excel exports, spending analysis |
| local.js and docs/ | Standalone role-switching demo only |
| server.mjs | Local Node HTTP adapter using SQLite, Poppler and Tesseract for integration testing |
| scripts/ | Build, deployment and Chrome tests |

Cloudflare uses Workers AI toMarkdown on searchable PDFs and Gemma 4 26B A4B IT for structured fields and image reading. Reasoning is disabled so the model returns JSON. If model parsing fails on a readable PDF, label matching is the fallback. A scanned PDF with no text layer is read from its embedded page image. A 64-tree Isolation Forest scores positive invoices within the filtered report. It needs four invoices and flags above-median values scoring over 0.62. Changes between the last two available months and top vendors use arithmetic. The Pages demo uses PDF.js, Tesseract.js and field patterns. Sample buttons inject known text and do not test OCR.

## Deployment

### Existing standalone Pages site

Run this from the original deployment directory after updating source files. Preserve the configured `wrangler.json`, `.wrangler/` project marker, `accounts.js` and private `logins.txt`.

```sh
node scripts/standalone.mjs
```

The script builds the Worker and deploys to the fixed Pages project `mindrift-dms-oluhle`. It reuses the MindRift D1 database, R2 bucket and accounts. A GitHub commit alone does not deploy this site.

### Fresh installation on a separate Cloudflare account

Use Node.js 24 with npm. Enable R2 on your Cloudflare account and ensure Workers AI is available. Extract the GitHub ZIP and open a terminal in the folder containing this README.

```sh
node scripts/deploy.mjs
```

1. Sign in to Cloudflare in the browser opened by Wrangler. Review any provisioning prompts. Wrangler creates the D1 and R2 bindings and publishes the Worker. The script applies the SQL migration afterwards. Wait for migration success.
2. Open the printed HTTPS workers.dev address in a private window. The first screen must ask for a password. If you see a role-switching demo, you opened the wrong URL.
3. Use the five generated role/password pairs in local logins.txt. Send them privately to the evaluator. Never post logins.txt, accounts.js, dist, .env or data in an issue or a repository. The GitHub ZIP excludes credentials. Keep the same local folder for repeat deployments. Rebuilding from a new folder generates new passwords. Existing sessions expire after eight hours.
4. Upload a synthetic searchable invoice PDF and a JPEG or PNG credit note. Check extracted values, correct and submit. Test rejection and all approvals, then download a report. Confirm your account can run the model before submitting. No live deployment is implied by a successful CI dry run.

The script explicitly binds R2 and uses Wrangler provisioning for D1. If you already have a database and bucket, set database_name and database_id under d1_databases and bucket_name under r2_buckets in wrangler.json first. Use dedicated resources. [Automatic provisioning](https://developers.cloudflare.com/changelog/post/2025-10-24-automatic-resource-provisioning/) · [D1 migrations](https://developers.cloudflare.com/workers/wrangler/commands/d1/)

## Local verification

On Linux with Node 24, Python, Poppler utilities, Tesseract English, DejaVu fonts and util-linux, in a fresh disposable checkout run

```sh
umask 077
node accounts.mjs > accounts.js 2> logins.txt
bash scripts/build.sh
node test.mjs logins.txt
python -m pip install httpx reportlab pillow playwright
python scripts/integration.py
python scripts/secure_browser.py
node scripts/deploy.mjs --check
```

The browser test needs Chrome. For interactive local testing run node server.mjs and open http://localhost:3000 in Chrome. Use localhost only for this HTTP adapter. Use the Worker over HTTPS for remote access. Run node scripts/pages.mjs after changing ui.js or local.js and commit docs/index.html. GitHub Pages publishes main /docs.

## Limitations

Use synthetic English ZAR documents. One account represents each role. The record history identifies the account, so shared passwords cannot distinguish people. Cloudflare receives document contents for inference. Recognition can fail on unfamiliar layouts or poor scans. Review all fields. Exports require CDN access. The application loads the full accessible register and has no antivirus service. Local OCR tests and simulated Workers AI responses do not measure production model accuracy.
