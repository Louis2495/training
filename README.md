# Uptrack

Uptrack is a GitHub Pages–ready training video tracker for trying a learner and administrator workflow in one browser. It opens as the demo administrator, Louis Anderson (louisanderson477@gmail.com). Use the profile menu to switch to Jordan Lee and try the learner experience.

- **Library** supports search and category filters. Six short sample lessons are bundled.
- **My progress** displays watch coverage and resumes unfinished videos. Rewatching a section does not add extra credit. Skipping ahead leaves the skipped section incomplete.
- **Admin** shows progress by person and video. Manage videos using direct HTTPS links to MP4 or WebM files. Under People, create profiles, edit names and emails, and assign the Administrator role. Deleting a video also removes its watch history in the browser.

## Run and publish

Run `npx http-server . -p 3000 -c-1` from the repository root and open `http://localhost:3000/`.

In the repository's **Settings → Pages**, choose **Deploy from a branch**, then **main** and **/(root)**. The site uses relative asset URLs so it also works at a project path such as `/training/`.

## Demo scope

Profiles, catalog edits, and watch history use local browser storage. Switching profiles simulates role-specific views. Anyone with access to that browser profile can switch to an administrator, and clearing site data resets the workspace. Data does not sync between browsers or devices. A company rollout with private videos, authenticated accounts, and centralized reporting needs authentication and shared storage that enforce access on the server. Use sample data on the Pages demo.
