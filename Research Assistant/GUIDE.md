# Research Assistant: The Loneliest 'S'

This is the instruction book for the study website on this computer. The site is already set up. You use it in a web browser at [http://localhost:3000](http://localhost:3000).

The site is for one teacher. It keeps student names, consent, recordings, scores, and articles in a private place. Student names are not written into the page files.

You do not need to know how a terminal or a database works. Follow the steps in order. Leave the black text window open while you use the site.

# How to start the server on this computer

The site will not save anything until a small helper program is running. That program is called the server. Start it once each time you sit down to work.

1. Open a terminal in Cursor. Use the **Terminal** menu at the top and choose **New Terminal**. A panel opens at the bottom of the window.
2. Stay in the Research Assistant folder. That is the folder that contains this guide. If the line in the panel ends with `server`, type `cd ..` and press Enter.
3. Run `npm run install-server` (only the first time). Type `npm run install-server` and press Enter. Wait until it stops. You do not need to do this again on later days.
4. Run `npm start`. Type `npm start` and press Enter. Wait until you see a line that says the site is at [http://localhost:3000](http://localhost:3000).
5. Open [http://localhost:3000](http://localhost:3000) in the browser. Use the address bar. Do not open the `index.html` file by double-clicking it. That shortcut cannot save students or recordings.

If you see a 'port already in use' error, restart your computer or close other terminal windows.

Leave this terminal open. If you close it, or press Ctrl+C in it, the site stops saving. Start it again with `npm start` the next time.

# Sign in

1. On the site, press **Settings** at the top right.
2. Press **Sign in**.
3. Type the teacher email and password.
4. Press **Sign in** again.

When you are signed in, the same menu item says **Sign out**. Press that when you are finished for the day.

If the page says it could not connect, the server is not running. Go back to “How to start the server on this computer.”

# How to move around

The menu on the left has five sections:

- **Dashboard** shows simple counts.
- **Students** is the class list.
- **Recordings & Coding** is where audio is uploaded and scored.
- **Articles** is for finding papers and keeping your own PDFs.
- **Stats & Report** is for charts and the anonymized download.

On a small screen, press **Menu** to show that list.

The search box at the top only filters what is already on the page. It does not search the internet.

Playback Feedback is a separate screen for the student who was just coded. It is not in the left menu. You open it from Recordings & Coding. **Back to Recordings** returns you to the class recordings.

# How to add or edit a student

## Add a student

1. Open **Students**.
2. Type the student’s name.
3. Choose the level: **A2** or **B1**.
4. Type a parent contact if you have one. You may leave it blank.
5. Choose **Consent pending** or **Signed**.
6. If you have the signed consent form, choose that PDF. Only a PDF is accepted.
7. Press **Add student**.

The new name appears in the table. You do not add a student by typing into the page file.

## Change a student

Click the student’s row, the consent label (**signed** or **Consent pending**), or **Open profile**. A panel opens on the right.

You can change:

- **Level** (A2 or B1)
- **Parent contact**
- **Consent** (Consent pending or Signed)

Press **Save changes**. The table updates immediately. You do not reload the page.

## Why consent matters

A student marked **Consent pending** cannot be chosen for a new recording, cannot be coded, and cannot be used in Playback. The page will say that consent is pending.

When the signed form is on file, open that student, set **Consent** to **Signed**, and press **Save changes**. That student can then be recorded and coded.

# How to upload a recording and code it

Only do this for a student whose consent is **Signed**.

## Upload

1. Open **Recordings & Coding**.
2. Under **Student**, choose that student. Pending students are not in this list.
3. Type a task name, such as Reading Task A. If the task is a pre-test, put the word “pre” in the name. If it is a post-test, put the word “post” in the name. The charts use those words.
4. Press the blue **Upload recording** button, or drop the audio file in the dashed box.
5. Wait. The page turns the audio into a smaller file, saves it, and tries to write down the words. A file larger than 25 MB is refused.

If the private recording space is getting full, a yellow warning appears at the top. Delete old files before you upload more. Ask a technician if you are not sure which files to delete.

## Code the recording

1. In the recordings table, press the student’s name on that row.
2. The **Two-Tier Coding** area opens. Yellow words are possible word-final /s/ targets.
3. For each yellow word, choose a **TLU** score: **correct** or **incorrect**.
4. For each yellow word, choose a sound tag: **clear /s/**, **hidden /s/**, **dropped**, or **"eu" added**.
5. You can press **Play 0.5s** to hear that word.
6. While the recording is playing, **Pause** holds it at the current time. The button then says **Resume**. Press **Resume** to continue from that same moment. The button says **Pause** again. **Stop** ends the sound and the clock returns to **00:00**.
7. Press **Save coding**.

The row then shows **Coded**, a TLU percent, and the sound tags. Two buttons appear: **Back to Recordings** and **Start playback session for this student**.

You must choose both a TLU score and a sound tag for every yellow word before the page will save.

# How to start Playback and submit answers

Playback is for one student at a time. It plays up to three short clips from that student’s own coded recordings. No other student’s audio is on that screen.

1. After you save coding, press **Start playback session for this student**. You can also press **Start playback session** at the top of **Recordings & Coding**. That button uses the student you just coded.
2. For each clip, press **Play clip**.
3. **Pause** holds the clip at the current time and the button changes to **Resume**. **Resume** continues from that same moment. **Stop** returns the clock to **00:00**.
4. Circle one answer: **I heard the /s/ clearly**, **It was hidden**, or **It was missing**.
5. Do this for every clip.
6. Press **Submit my answers**.

The page says **Thanks! Your answers were saved.**

If you press Submit before every clip has an answer, the page asks you to circle one choice for each clip.

If you press **Start playback session** before a recording is coded, the page says to code a recording first.

A student whose consent is still pending cannot use Playback. After the study is closed, these answers stay as they were saved.

# Articles and My Shelf

Open **Articles**. There are two tabs: **Search** and **My Shelf**.

## Search and save

1. Stay on **Search**.
2. Type keywords.
3. Press **Search OpenAlex**.
4. On a result you want to keep, press **Save to My Shelf**.

The site tries OpenAlex first. If that fails, it tries another paper search. **Open in Google Scholar** leaves this site and opens Google with the same keywords.

## Upload your own PDF

1. Open the **My Shelf** tab.
2. Press **Upload article PDF**.
3. Choose a PDF. Any other kind of file is refused, and the page says **Only PDF files are allowed**.
4. Wait until the file appears in the list.

The title is the file name. Press **Download** to open that PDF. The link lasts about one hour. If it stops working, press **Download** again.

Papers you saved from search may show **Summarize**. That asks for a short three-sentence summary. Your own PDF uses **Download** instead.

# Stats, the anonymized file, and closing the study

Open **Stats & Report**.

The two charts use coded recordings. Until you have coded some, the shapes are only a guide. Tasks with “pre” and “post” in the name are compared when both exist.

**Explain in plain English** writes one short paragraph about the pre/post scores and the sound tags.

## Download an anonymized file

1. Under **Export**, choose **TLU scores**, **Sound tags**, or **Articles**.
2. Under **Format**, choose **CSV** or **Word**.
3. Press **Download anonymized file**.

Students appear as S01, S02, and so on. Names, parent contacts, consent files, and audio links are not in the file. The real names stay only in the private database.

## Close the study

Press **Close study** only when the study is finished. The page asks you to confirm.

Closing the study downloads an anonymized TLU file and saves the study as closed. Playback answers stay read-only. The coded recordings you already saved stay in the table.

You can still upload another recording after that. Open **Recordings & Coding**, choose a student whose consent is **Signed**, type a task name, and press **Upload recording** or use the dashed box. The closed study stays saved while you add that file. Saving a new coding score stays locked, so the checkpoint you finished stays as you left it.

A note reminds you to keep the study files for 3 years and then delete them.

# Settings: Profile and Privacy & consent

Press **Settings** at the top right.

## Profile

Press **Profile**. The panel shows the email you used to sign in.

To change the password:

1. Press **Change password**.
2. Type the new password in both boxes. It must be at least 6 characters, and both boxes must match.
3. Press **Update password**.
4. The panel says **Password updated.**

If you are not signed in, the panel asks you to sign in first.

## Privacy & consent

Press **Privacy & consent**. Read the policy for this study. It covers what is collected, where it is stored, how it is used, how long it is kept, and how consent works.

Press **Download consent form template (PDF)** for a blank form. It has lines for the student name, the parent or guardian name, a signature, and the date. Print it, have it signed, then upload that signed PDF when you add or update the student.

# Secret keys

The file `.env.local` sits in the main project folder. It holds the secret keys for Supabase, AssemblyAI, and the other services this site uses.

- Never share this file.
- Never email it.
- Never upload it to the internet or to a public folder.
- Do not paste those keys into the page, the style file, or the script file.

If a key must be changed, ask a technician. After a technician edits `.env.local`, the server must be stopped and started again with `npm start`.

# Folders to leave alone

- `assets/` is the ready-made look of the site. Do not change this folder unless a technician tells you to. Editing it can break the menu and the buttons.
- `documents/` holds teaching files and the blank consent form. Do not rename, move, or delete files in this folder unless you mean to. The **Download consent form template (PDF)** button looks for a file in this folder.

You can look at `images/` for the logo. Do not rename `logo.png`.

# If something looks wrong

- **The page says it could not connect.** The server is not running, or the browser is not at [http://localhost:3000](http://localhost:3000). Start the server again and use that address.
- **The address is already in use.** Close other terminal windows, or restart the computer, then start the server again.
- **Sign in fails.** Check the teacher email and password. If they are correct and it still fails, ask a technician to check `.env.local`.
- **A student cannot be coded.** Consent is still pending. Edit the student, set consent to **Signed**, and save.
- **Upload article PDF refuses the file.** Choose a real PDF, not a Word file or a picture.
- **The logo is missing.** The file must be named `logo.png` and must stay inside `images/`.
