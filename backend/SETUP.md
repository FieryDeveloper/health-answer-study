# Setup

The study page is static. It needs two settings in `config.js` before it can run on Prolific: the address that stores the answers, and the Prolific completion code.

## 1. Create the place where answers are stored (about 5 minutes)

1. Create a new Google Sheet. Name it, for example, "Health answer study data".
2. In the sheet, open **Extensions > Apps Script**.
3. Delete the code that is there and paste the contents of [`Code.gs`](Code.gs). Save.
4. Click **Deploy > New deployment**. Choose the type **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Click **Deploy** and allow the permissions that Google asks for.
6. Copy the **Web app URL**. It ends in `/exec`.
7. Open that URL in a browser. It should show `{"ok":true,"service":"health-answer-study"}`.

Put the URL in `config.js`:

```js
endpoint: "https://script.google.com/macros/s/....../exec",
```

The sheet gets two tabs on the first answer.

- `responses` has one row per rated task: participant, item, the two labels, seconds, comment.
- `sessions` has one row per event (start, quiz attempt, complete). The `complete` row holds all ratings of that participant again as JSON, as a backup.

If you change `Code.gs` later, use **Deploy > Manage deployments > Edit > New version**. The URL stays the same.

## 2. Create the study on Prolific

1. **Study link.** Choose "I'll use URL parameters" and enter

   ```
   https://<your-page>/?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}
   ```

2. **Completion.** Choose "I'll redirect them using a URL". Prolific shows a completion code. Put it in `config.js`:

   ```js
   completionCode: "C1ABCDEF",
   ```

3. **Device.** Allow desktop only. The two answers are shown side by side.
4. **Time.** Set the estimated time to match `estimatedMinutes` in `config.js`, and pay for that time.

To split the tasks over two shorter studies, add `&set=A` to one study link and `&set=B` to the other. Each then shows half of the tasks.

## 3. Test before you publish

- Open the page without any parameters. A yellow bar says that this is a test session. Go through it once and check that rows arrive in the sheet.
- Use the **Preview** button on Prolific. It opens the page with a real participant ID and returns you to Prolific at the end.
- Delete the test rows from the sheet before the study starts.

A preview link jumps to any screen, for example `?stage=task&i=3` or `?stage=instructions`. These links work only without a Prolific ID.
