# Uptrack

Uptrack is a training video tracker with email and password sign-in, a searchable list, and shared team progress. The library comes with six sample lessons. Learners can resume a video, and seeking past a section leaves it incomplete until the section plays.

## Try the GitHub Pages version

With the default `config.js`, open the site and choose **Create an account**. Use **louisanderson477@gmail.com** to start the browser’s administrator account. Other sign-ups receive learner access. You can also add sample accounts under **Admin → People**.

This mode checks passwords against salted hashes stored in the current browser. Accounts, catalog edits, and progress are tied to the current browser profile and site address. Other devices or browser profiles start a separate workspace. Anyone who can edit that browser’s stored data can bypass local controls. Use sample data and test passwords, and keep company records in the hosted-server version. Clearing site data removes the test workspace, including its passwords and progress.

Use **Admin → Make required** to assign one or more videos to specific people or everyone in the workspace. Assigned videos appear under **Required** in each recipient’s library. Existing watch progress carries over. On **My progress**, select a count to view the corresponding list.

## Run the account server locally

Use Node.js 24 or later. There are no packages to install. On first startup, provide an administrator password of at least 12 characters through `UPTRACK_ADMIN_PASSWORD`. In Bash, enter it without displaying it:

```bash
read -rs -p "Initial Uptrack admin password: " UPTRACK_ADMIN_PASSWORD
printf '\n'
UPTRACK_ADMIN_PASSWORD="$UPTRACK_ADMIN_PASSWORD" HOST=127.0.0.1 node server.mjs
```

Open `http://localhost:3000/` and sign in as **louisanderson477@gmail.com** with the password you entered. Startup stores a password hash in the database. On subsequent starts, omit `UPTRACK_ADMIN_PASSWORD`. Set `UPTRACK_DB` to an absolute path on persistent storage when deploying or backing up the database.

Open **Admin → People** to create employee accounts, assign administrator access, edit names and emails, or choose **Reset password** to set a new password and sign the account out of active sessions. Share initial passwords privately. Employees can change their passwords from the account menu. Use **Manage videos** to upload MP4 or WebM files up to 32 MB, add embeddable YouTube links, attach optional thumbnails, and delete videos. **Team progress** shows each employee’s status per video.

## Deploy shared accounts with GitHub Pages

1. Run `node server.mjs` on a Node.js 24+ host behind HTTPS. Give it persistent storage, set `UPTRACK_DB` to a database path on that storage, and supply `UPTRACK_ADMIN_PASSWORD` through the host’s secret settings on first startup. Set `UPTRACK_PAGES_ORIGIN` to the frontend’s exact origin, for example `https://louis2495.github.io`, without the repository path. The host can set `PORT` as needed.
2. Set `apiOrigin` in `config.js` to the API’s HTTPS origin and push that configuration to `main`. The origin is a public URL. Keep passwords and database files out of Git.
3. In **Settings → Pages**, choose **Deploy from a branch**, then **main** and **/(root)**. The public Pages site loads the sign-in screen. The API enforces employee and administrator permissions and stores progress.

The Node server can also serve the frontend and API under one HTTPS origin. Leave `apiOrigin` blank for that setup.

Only the demo media is bundled in the repository. Browser-mode uploads stay in that browser. Server-mode uploads are stored in its database. YouTube controls playback for linked videos. An unlisted YouTube link is viewable by anyone who has it. Completion records playback coverage as reported by the browser and does not establish attention or prevent deliberate falsification by an authenticated user.

The original profile-switching demo and the browser-local password mode use separate storage. The browser-local password workspace and the account server also use separate data.
