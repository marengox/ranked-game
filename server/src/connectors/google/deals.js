// The company's customers folder in Drive: each new customer in it is offered to the outreach pipeline as a qualified
// signal (only a signed-document notice makes a deal).

const FOLDER = 'application/vnd.google-apps.folder';
// Names skipped in the customers folder by default: anything starting with '_', templates and demos.
export const DEFAULT_IGNORE = ['_*', 'Template*', 'Demos'];
const glob = (pattern) => new RegExp('^' + String(pattern).trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
export const ignoredName = (name, ignore = DEFAULT_IGNORE) => ignore.some((p) => p && glob(p).test(String(name ?? '').trim()));

// A new customer is a new item in the customers folder, on the day it was created:
// - layout 'folders' (the default): one subfolder per customer; a folder created since a date is a new customer.
// - layout 'files': every new file (a signed order form, a contract) is a new customer, named after the file.
export async function customerFolders(drive, since, { folderId, layout = 'folders', ignore = DEFAULT_IGNORE } = {}) {
  if (!folderId) return [];
  const quoted = String(folderId).replaceAll('\\', '\\\\').replaceAll("'", "\\'");
  const kind = layout === 'files' ? `mimeType!='${FOLDER}'` : `mimeType='${FOLDER}'`;
  const items = [], tokens = new Set();
  let pageToken;
  do {
    const params = new URLSearchParams({
      q: `'${quoted}' in parents and trashed=false and ${kind} and createdTime > '${new Date(since).toISOString()}'`,
      supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', fields: 'nextPageToken,files(id,name,createdTime)', pageSize: '200',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await drive.get(`https://www.googleapis.com/drive/v3/files?${params}`);
    items.push(...(data.files ?? []));
    pageToken = data.nextPageToken;
    if (pageToken && tokens.has(pageToken)) throw new Error('Google Drive repeated a page token');
    if (pageToken) tokens.add(pageToken);
  } while (pageToken);
  const strip = (name) => layout === 'files' ? String(name).replace(/\.[a-z0-9]{2,5}$/i, '') : String(name);
  return items.filter((f) => !ignoredName(f.name, ignore))
    .map((f) => ({ ref: `drive:${f.id}`, at: f.createdTime, name: strip(f.name) }));
}
