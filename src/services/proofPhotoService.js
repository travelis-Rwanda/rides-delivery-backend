import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import formidable from 'formidable';
import config from '../config/index.js';
import { invalid } from '../errors.js';

const { proofPhotoDirectory } = config.handover;
const rules = config.handover;

const ALLOWED_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/heic', 'heic'],
]);

export function parseUpload(req) {
  const form = formidable({
    maxFileSize: rules.proofPhotoMaxBytes,
    multiples: false,
    filter: ({ mimetype }) => ALLOWED_TYPES.has(mimetype),
  });
  return new Promise((resolve, reject) => {
    form.parse(req, (error, fields, files) => {
      if (error) {
        const message = String(error.message || error.code || '');
        return reject(invalid(
          /maxFileSize|too large/i.test(message)
            ? `Proof photo is too large (max ${rules.proofPhotoMaxBytes} bytes)`
            : 'Invalid proof photo upload',
        ));
      }
      const file = Array.isArray(files.photo) ? files.photo[0] : files.photo;
      if (!file) return reject(invalid('A proof photo is required'));
      if (!ALLOWED_TYPES.has(file.mimetype)) return reject(invalid('Unsupported proof photo type'));
      if (file.size > rules.proofPhotoMaxBytes) return reject(invalid('Proof photo is too large'));
      resolve({ file, fields });
    });
  });
}

export async function saveProofPhoto(requestId, file) {
  const directory = path.resolve(process.cwd(), proofPhotoDirectory);
  await mkdir(directory, { recursive: true });
  const extension = ALLOWED_TYPES.get(file.mimetype);
  const filename = `${requestId}-${randomUUID()}.${extension}`;
  const reference = path.join(proofPhotoDirectory, filename);
  await writeFile(path.resolve(process.cwd(), reference), await readFile(file.filepath));
  await unlink(file.filepath).catch(() => {});
  return reference;
}

/** Apply PROOF_PHOTO_RETENTION_DAYS to uploaded files. */
export async function cleanupExpiredProofPhotos(now = new Date()) {
  const directory = path.resolve(process.cwd(), proofPhotoDirectory);
  const files = await readdir(directory).catch(() => []);
  const cutoff = now.getTime() - rules.proofPhotoRetentionDays * 86_400_000;
  let removed = 0;
  for (const filename of files) {
    const absolute = path.join(directory, filename);
    const info = await stat(absolute).catch(() => null);
    if (info?.isFile() && info.mtimeMs < cutoff) {
      await unlink(absolute).catch(() => {});
      removed += 1;
    }
  }
  return removed;
}

export async function readProofPhoto(reference) {
  const absolute = path.resolve(process.cwd(), reference);
  if (!absolute.startsWith(path.resolve(process.cwd(), proofPhotoDirectory))) {
    throw invalid('Invalid proof photo reference');
  }
  const content = await readFile(absolute);
  const extension = path.extname(absolute).slice(1).toLowerCase();
  const mime = [...ALLOWED_TYPES.entries()].find(([, value]) => value === extension)?.[0] || 'application/octet-stream';
  return { content, mime };
}
