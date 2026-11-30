export const AVATAR_THUMBNAIL_SIZE = 128;
export const AVATAR_THUMBNAIL_BATCH = 8;
export const AVATAR_THUMBNAIL_MAX_BYTES = 16 * 1024;
export const AVATAR_FILE_MAX_BYTES = 5 * 1024 * 1024;

export function ownedAvatarPath(owner, path) {
  if (typeof path !== 'string' || !owner) return false;
  const [folder, file, extra] = path.split('/');
  return folder === owner && extra === undefined && /^[\w.-]+\.(?:jpe?g|png|webp)$/i.test(file || '');
}

export function avatarThumbnailPath(path) {
  const [folder, file] = path.split('/');
  return folder + '/thumb-v1/' + file + '.jpg';
}
