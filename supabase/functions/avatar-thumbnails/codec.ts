import {PhotonImage, SamplingFilter, resize} from 'npm:@cf-wasm/photon@0.4.0/node';
import {imageSize} from 'npm:image-size@2.0.2';
import {AVATAR_THUMBNAIL_SIZE, AVATAR_THUMBNAIL_MAX_BYTES} from '../_shared/avatar-files.js';

export function encodeAvatarThumbnail(bytes: Uint8Array): Uint8Array | null {
  const {width, height, type} = imageSize(bytes);
  if (!width || !height || width * height > 12_000_000 || !['jpg','png','webp'].includes(type || '')) return null;
  const image = PhotonImage.new_from_byteslice(bytes);
  try {
    const scale = Math.min(1, AVATAR_THUMBNAIL_SIZE / Math.max(width, height));
    const small = resize(image, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), SamplingFilter.Triangle);
    try {
      const jpeg = small.get_bytes_jpeg(72);
      return jpeg.byteLength <= AVATAR_THUMBNAIL_MAX_BYTES ? jpeg : small.get_bytes_jpeg(50);
    } finally {
      small.free();
    }
  } finally {
    image.free();
  }
}
