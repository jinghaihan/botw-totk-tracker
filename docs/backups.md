# Back up and restore profiles

Clearing site data removes local profiles, even if the browser granted the tracker persistent storage.

## Automatic backups

In **Settings → Import & backup**, choose a folder. The tracker creates a `Zelda Notes Backups` subfolder. If your browser does not support folder access, use **Export** to save a JSON backup instead.

- `latest.json` updates 30 seconds after the first change. The tracker also tries to save when the page goes into the background. Select **Back up now** before closing if changes are pending.
- `daily-YYYY-MM-DD.json` holds the first backup of the day. The tracker keeps daily backups for 30 calendar days.
- `before-*.json` preserves progress before an import, restore, sync, or profile deletion. If the tracker cannot save this copy to your configured folder, it cancels the operation. These copies stay until you delete them.

## Restore progress

Select the backup folder again to preview the latest backup, or import a JSON file from the folder. Restore as a new profile to keep existing profiles intact.

If the tracker reports a storage error, export the last readable copy before refreshing the page. It may lack the change that failed to save.
