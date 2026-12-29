import { MAX_LOGO_LENGTH } from '../../models/design.mjs';

const SIZES = [800, 500, 300, 150];

// Drawing the picture again turns a phone photo upright, and leaves out hidden details such as where it was taken.
export async function toLogo(picture) {
  const image = new Image();
  image.src = picture;
  await image.decode();
  const { naturalWidth, naturalHeight } = image;
  const canvas = document.createElement('canvas');
  for (const size of SIZES) {
    const scale = Math.min(1, size / Math.max(naturalWidth, naturalHeight));
    canvas.width = Math.max(1, Math.round(naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const logo = canvas.toDataURL('image/png');
    if (logo.length <= MAX_LOGO_LENGTH) return logo;
  }
  throw new Error('This picture is too detailed for a logo. Choose a simpler one.');
}
