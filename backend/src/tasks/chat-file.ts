import { isUtf8 } from 'node:buffer';

// Only recognized raster images can be previewed. All other files download
// as binary regardless of the browser-supplied name or content type.
function previewType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (bytes.toString('hex', 0, 4) === '52494646' && bytes.toString('hex', 8, 12) === '57454250') {
    return 'image/webp';
  }
  return 'application/octet-stream';
}

export function chatFileData(file: Express.Multer.File) {
  // Multer decodes multipart filenames as Latin-1, including UTF-8 browser names.
  const bytes = Buffer.from(file.originalname, 'latin1');
  const original = isUtf8(bytes) && bytes.toString('latin1') === file.originalname
    ? bytes.toString('utf8') : file.originalname;
  const name = original.replace(/[\x00-\x1f\x7f/\\\u202a-\u202e\u2066-\u2069]/g, '_').trim();
  return {
    fileName: Array.from(name).slice(0, 255).join('') || 'attachment',
    fileSize: file.size,
    mimeType: previewType(file.buffer),
    content: new Uint8Array(file.buffer),
  };
}
