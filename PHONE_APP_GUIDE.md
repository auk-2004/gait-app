# Gait Check on your phone: publishing and using it

The app is a website that does all its work **inside the phone's browser**: pose detection, gait features and the model. Once it's published (free, with GitHub Pages) and added to the home screen, it runs on the phone without your laptop. After the first use it also works offline.

---

## 1. Try it on your laptop first (optional, 5 minutes)

The app must be opened through a web server, not by double-clicking `index.html`.

1. Open Command Prompt (Windows) or Terminal (Mac) **in the app folder**.
2. Run `python -m http.server 8000`.
3. Open **http://localhost:8000** in Chrome.
4. Test without videos: in **Calibrate**, choose `.npy` files of healthy Martínez people from `pd/out/seqs/`. In **Screen**, choose a person's `.npy` files and click Analyze.

Stop the server with Ctrl+C.

## 2. Publish it with GitHub Pages (free)

1. **Create an account** at https://github.com, if you don't have one.
2. **Create a repository:**
   - click **+ → New repository**;
   - name it, for example `gait-check`;
   - visibility **Public** (GitHub Pages is free for public repositories);
   - click **Create repository**.
3. **Upload the files:**
   - on the new repository's page, click **uploading an existing file**;
   - unzip `gait-check-phone-app.zip` on your laptop, open the folder, select **everything inside it** (including the `css`, `js`, `models`, `vendor`, `icons` and `tools` folders and the `.nojekyll` file) and drag it into the browser window. Chrome and Edge keep the folders when you drag them;
   - click **Commit changes**.
   - The largest file (`vendor/tasks-vision/wasm/vision_wasm_internal.wasm`, about 15 MB) is below GitHub's 25 MB limit for uploads in the browser.
4. **Turn on Pages:**
   - go to **Settings → Pages**;
   - under **Build and deployment**, set **Source: Deploy from a branch**, **Branch: main**, folder **/ (root)**;
   - click **Save**.
5. Wait 1–2 minutes and refresh the Pages settings. It shows your link, for example **https://your-name.github.io/gait-check/**.

**Before making it public, check the dataset licences.** A public repository makes `models/model.json` (the trained model) downloadable by anyone. The model contains no videos or personal data, only decision trees. But it was trained on CARE-PD, TULIP and the Martínez dataset, so check their terms on sharing trained models. If sharing isn't allowed, see "Without a public repository" at the end.

## 3. Install it on the phone

1. Open your link in **Chrome (Android)** or **Safari (iPhone)**.
2. Add it to the home screen:
   - **Android:** ⋮ → **Install app** or **Add to Home screen**;
   - **iPhone:** Share → **Add to Home Screen**.
3. Open it from the new **Gait Check** icon. It opens full screen, like an app.
4. **First video:** the app downloads the pose model, about 30 MB and only once. Use Wi-Fi for this. After that, the app works **without internet**.

## 4. Using it

1. **How to record:** read the checklist, then **Record a clip** and check that the body is found. You'll see the skeleton drawn on four frames.
2. **Calibrate (once per room and camera position):**
   - record **at least 6 healthy people**, with several clips each, so you reach at least 18 analysis windows. Each 10-second clip gives about 4;
   - give the setup a name;
   - tap **Build reference**.
3. **Screen:**
   - choose the reference for the setup;
   - optionally type a person code (not a name);
   - add **5 to 8 clips** and tap **Analyze**.

   You get:
   - the band (low / borderline / high) with a 90% interval;
   - a plain-language summary;
   - the walking-speed check;
   - the charts and the feature table.

   **Save as PDF / print** makes a report: choose "Save as PDF" in the print dialog.
4. **History:** a person's visits over time, if you entered a code.
5. **About:** model details, known limits, and **backup and restore** of your references and history.

**Speed:** each clip is processed on the phone, which takes roughly 1–3× the clip's length on a recent phone and longer on older ones. Keep the screen on while it works.

**Privacy:** videos never leave the phone. References and history are stored in the browser on that phone only. Clearing the browser's site data deletes them, so use **Download backup** in About now and then.

## 5. Check that the phone gives the same results as Python

The phone app's features and model were checked against the Python code: on the same pose sequences they agree to about 15 decimal places. To see this yourself on real data:

1. In Colab, score one person's stored sequences with Python:

   ```
   !python /path/to/tools/python_score.py --pd /content/drive/MyDrive/pd --out /content/drive/MyDrive/pd/out \
       /content/drive/MyDrive/pd/out/seqs/<file1>.npy /content/drive/MyDrive/pd/out/seqs/<file2>.npy
   ```

2. Copy the same `.npy` files to the phone (or use the laptop test from section 1). In **Screen**, choose the reference **default**, add those files and tap **Analyze**.
3. The **score** must be identical. The 90% interval can differ slightly, because it comes from random resampling.

For **videos**, the result can differ a little from the laptop app, because the phone's browser reads the frames itself. Compare a few people on both and note the difference in your report.

## 6. Updating the app

Every change on GitHub updates the app on every phone.

- **Edit a file:** on GitHub, open the file → pencil icon → change → **Commit changes**. Or upload a new version of the file.
- **Always raise the version in `sw.js`** after any change, for example `const VERSION = "gaitcheck-v1.1";`. Without this, phones keep the old files they stored for offline use. Also change `APP_VERSION` in `js/app.js` so results show which version produced them.
- On the phone, close and reopen the app (twice if needed) to load the new version.
- **New model after retraining:** in Colab (scikit-learn 1.6.1), run:

  ```
  !python tools/export_model.py --model pd/out/pdgait_model.joblib --reference pd/out/pdgait_reference.json \
         --compare pd/out/results_pdgait_compare.csv --out models
  ```

  Then upload the new `models/model.json` and `models/reference_default.json` and raise the version in `sw.js`. The model's fingerprint appears in every result.
- **Version history:** GitHub keeps every commit. To go back, open **History**, pick an older commit, and restore the files from it. Use **Releases** to name versions (v1.0, v1.1, …).

## 7. If something goes wrong

| Problem | What to do |
|---|---|
| "this browser cannot read the video format" | On iPhone: Settings → Camera → Formats → **Most Compatible** (H.264). Or record with the app's **Record a clip** button. |
| Pose model download fails | Connect to the internet for the first video. To avoid the download, put `pose_landmarker_heavy.task` (from the link in `js/pose.js`) into `models/`. It's 30 MB, so upload it with GitHub Desktop or git, because the browser limit is 25 MB. |
| Very slow analysis | Close other apps, keep the screen on, use shorter clips (8–10 s). Older phones may take several minutes per clip. |
| Page is blank on the laptop | Use `python -m http.server` (section 1), not a double-click on `index.html`. |
| Changes don't appear on the phone | Raise `VERSION` in `sw.js`, then close and reopen the app. |
| "Could not save: storage is full" | Delete old references or history in the app, or clear old site data. |
| Pages link shows 404 | Wait a few minutes. Check that `index.html` is at the top of the repository, not inside a subfolder. |

## Without a public repository

If you can't make the model public:
- **Netlify Drop:** drag the folder onto app.netlify.com/drop. It hosts the site on a random link without a public repository. Check Netlify's current free plan first.
- **Cloudflare Pages:** offers direct upload in the same way.

Anyone with the link can still download the model file, so treat the link as private.
