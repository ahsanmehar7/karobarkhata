import { AppData, DriveBackupFile } from '../types';

const BACKUP_FOLDER_NAME = 'Karobar Khata Backups';
const LATEST_BACKUP_FILENAME = 'karobar-khata-latest.json';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

async function driveFetch(url: string, accessToken: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new DriveAuthExpiredError();
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive error (${res.status}): ${errText || res.statusText}`);
  }

  return res;
}

async function getOrCreateBackupFolder(accessToken: string): Promise<string> {
  const q = encodeURIComponent(
    `name='${BACKUP_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await driveFetch(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name)&spaces=drive`,
    accessToken
  );
  const searchData = await searchRes.json();
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id as string;
  }

  const createRes = await driveFetch(`${DRIVE_API}/files?fields=id`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = await createRes.json();
  return created.id as string;
}

export async function listDriveBackups(accessToken: string): Promise<DriveBackupFile[]> {
  const q = encodeURIComponent(
    `name contains 'karobar-khata-' and mimeType='application/json' and trashed=false`
  );
  const res = await driveFetch(
    `${DRIVE_API}/files?q=${q}&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime,size)&pageSize=25`,
    accessToken
  );
  const data = await res.json();
  return (data.files || []) as DriveBackupFile[];
}

function buildMultipartBody(metadata: Record<string, unknown>, jsonContent: string, boundary: string): string {
  return [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonContent,
    `--${boundary}--`,
  ].join('\r\n');
}

export async function uploadNewDriveBackup(
  accessToken: string,
  payload: AppData
): Promise<DriveBackupFile> {
  const folderId = await getOrCreateBackupFolder(accessToken);
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '_',
    String(now.getHours()).padStart(2, '0'),
    '-',
    String(now.getMinutes()).padStart(2, '0'),
  ].join('');
  const fileName = `karobar-khata-backup-${stamp}.json`;

  const boundary = 'karobar_khata_boundary_' + Date.now();
  const body = buildMultipartBody(
    {
      name: fileName,
      mimeType: 'application/json',
      parents: [folderId],
    },
    JSON.stringify({ ...payload, exportedAt: now.toISOString() }, null, 2),
    boundary
  );

  const res = await driveFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime,size`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  return (await res.json()) as DriveBackupFile;
}

export async function upsertLatestDriveBackup(
  accessToken: string,
  payload: AppData,
  existingFileId?: string
): Promise<DriveBackupFile> {
  const now = new Date();
  const content = JSON.stringify({ ...payload, exportedAt: now.toISOString() }, null, 2);

  if (existingFileId) {
    const res = await driveFetch(
      `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=media&fields=id,name,modifiedTime,size`,
      accessToken,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: content,
      }
    );
    return (await res.json()) as DriveBackupFile;
  }

  const folderId = await getOrCreateBackupFolder(accessToken);
  const boundary = 'karobar_khata_latest_' + Date.now();
  const body = buildMultipartBody(
    {
      name: LATEST_BACKUP_FILENAME,
      mimeType: 'application/json',
      parents: [folderId],
    },
    content,
    boundary
  );

  const res = await driveFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime,size`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }
  );
  return (await res.json()) as DriveBackupFile;
}

export async function downloadDriveBackup(
  accessToken: string,
  fileId: string
): Promise<AppData> {
  const res = await driveFetch(`${DRIVE_API}/files/${fileId}?alt=media`, accessToken);
  return (await res.json()) as AppData;
}

export async function deleteDriveBackup(
  accessToken: string,
  fileId: string
): Promise<void> {
  await driveFetch(`${DRIVE_API}/files/${fileId}`, accessToken, {
    method: 'DELETE',
  });
}

export function findLatestFile(files: DriveBackupFile[]): DriveBackupFile | undefined {
  return files.find((f) => f.name === LATEST_BACKUP_FILENAME);
}
